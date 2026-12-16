import { randomUUID } from "node:crypto";
import { auth } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { lessonById } from "@/lib/code-lab/lessons";
import { studioAccess, problem } from "@/lib/code-lab/access";
import { iceServers } from "@/lib/code-lab/ice";
import { sharedAction } from "@/lib/code-lab/together";
import { BoardMember, SharedBoard } from "@/models/CodeLabTogether";

function json(data: unknown) {
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function POST(req: Request) {
  if (
    req.headers.get("x-commonlab-studio") !== "1" ||
    (req.headers.get("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin")
  )
    return problem("Open the shared project in CommonLab.", 403);
  const session = await auth();
  if (!session?.user?.id) return problem("Sign in to work together.", 401);
  const parsed = sharedAction.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return problem("Check the shared project or invitation.");
  const a = parsed.data;
  const user = session.user.id;
  const workspace =
    a.op === "create"
      ? a.workspace
      : a.key.startsWith("class-")
        ? a.key.slice(6)
        : undefined;
  const access = workspace ? await studioAccess(workspace) : undefined;
  if (access?.error) return access.error;
  const key =
    a.op === "create"
      ? workspace
        ? "class-" + workspace
        : randomUUID()
      : a.key;
  await connectDB();
  const member = { _id: a.tab, room: key, user };
  const now = new Date();
  const live = { expires: { $gt: now } };
  if (a.op === "leave") {
    await BoardMember.deleteOne(member);
    return json({});
  }
  if (a.op === "create") {
    const board =
      access?.settings.starter.board ?? lessonById(a.lesson)?.starter.board;
    if (workspace && !access?.manages)
      return problem(
        "Only a course educator can start class collaboration.",
        403,
      );
    if (!board || a.project.board !== board)
      return problem("Choose a project for this lesson.");
    // A second start resumes the class board. It can never reset a peer's work.
    await SharedBoard.updateOne(
      { _id: key },
      {
        $setOnInsert: {
          owner: user,
          lesson: workspace ? undefined : a.lesson,
          workspace,
          rev: 1,
          mode: "edit",
          project: a.project,
        },
      },
      { upsert: true },
    );
  }
  const filter = { _id: key };
  const info = await SharedBoard.findOne(filter)
    .select("owner workspace lesson rev mode project.board")
    .lean();
  if (!info || info.workspace !== workspace)
    return problem("This shared board is unavailable.", 404);
  const manages = access ? access.manages : info.owner === user;
  const paused = !!access?.settings.paused && !manages;
  if (info.mode === "closed" && !manages)
    return problem("The host closed this board.", 403);
  const expires = new Date(Date.now() + 22_000);
  if (a.op === "join" || a.op === "create") {
    try {
      await BoardMember.updateOne(
        member,
        {
          $set: {
            expires,
            name: (session.user.name || (manages ? "Host" : "Guest")).slice(
              0,
              60,
            ),
          },
          $unset: { signals: 1 },
        },
        { upsert: true },
      );
    } catch {
      return problem("Reopen this invitation in a new tab.", 409);
    }
  } else if (!(await BoardMember.exists({ ...member, ...live })))
    return problem("Reconnect to the shared board.", 410);
  if (a.op === "signal") {
    if (a.tab === a.to) return problem("Choose another collaborator.");
    await BoardMember.updateOne(
      { _id: a.to, room: key, ...live },
      { $set: { ["signals." + a.tab]: a.description } },
    );
    return json({});
  }
  if (a.op === "mode") {
    if (!manages) return problem("Only the host can change access.", 403);
    await SharedBoard.updateOne(filter, {
      $set: { mode: a.mode },
      $inc: { rev: 1 },
    });
    if (a.mode === "closed")
      await BoardMember.deleteMany({ room: key, user: { $ne: user } });
  }
  if (a.op === "write") {
    if (paused || (!manages && info.mode !== "edit"))
      return problem("The board is read only.", 423);
    if (a.project.board !== info.project.board)
      return problem("Keep the assigned board or language.");
    // A stale editor must reconcile the authoritative version before retrying.
    const saved = await SharedBoard.updateOne(
      { ...filter, mode: info.mode, rev: a.rev },
      { $set: { project: a.project }, $inc: { rev: 1 } },
    );
    if (saved.modifiedCount)
      return json({ key, rev: a.rev + 1, mode: info.mode, manages, paused });
  }
  const row =
    a.op === "read" && a.rev === info.rev
      ? info
      : await SharedBoard.findOne(filter).lean();
  if (!row || (row.mode === "closed" && !manages))
    return problem("The host closed this board.", 403);
  const summary = {
    key,
    mode: row.mode,
    rev: row.rev,
    manages,
    paused,
    lesson: row.lesson,
    project: a.op === "read" && a.rev === row.rev ? undefined : row.project,
  };
  if (a.op === "write") return json({ ...summary, conflict: true });
  const previous = await BoardMember.findOneAndUpdate(
    member,
    {
      $set: { expires, ...(a.op === "read" ? { cursor: a.cursor } : {}) },
      $unset: { signals: 1 },
    },
    { returnDocument: "before" },
  ).lean();
  const others = await BoardMember.find({
    room: key,
    ...live,
    _id: { $ne: a.tab },
  })
    .select("_id name cursor")
    .limit(80)
    .lean();
  const peers = others.map((p) => ({
    tab: p._id,
    name: p.name,
    cursor: p.cursor,
  }));
  return json({
    ...summary,
    peers,
    signals: previous?.signals,
    ice: a.op === "join" || a.op === "create" ? await iceServers() : undefined,
  });
}

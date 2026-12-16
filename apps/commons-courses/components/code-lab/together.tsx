import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import {
  Check,
  Copy,
  Download,
  LoaderCircle,
  UsersRound,
  X,
} from "lucide-react";
import type { Room, Project } from "@/lib/code-lab/project";
import { inMyView, sameContent, type ShareMode } from "@/lib/code-lab/together";
import {
  LiveBoard,
  locked,
  togetherRequest,
  type LiveStatus,
} from "./live-board";
import { current, locationOf } from "./studio-notes";
import { downloadBlob } from "./creative-cloud";

function color(tab: string) {
  return "hsl(" + (parseInt(tab.slice(0, 6), 16) % 360) + " 65% 36%)";
}
function Cursors({
  board,
  view,
  peers,
}: {
  board: LiveBoard;
  view: string;
  peers: LiveStatus["peers"];
}) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let previous = 0,
      frame = 0;
    function move(e: PointerEvent) {
      const surface = current();
      if (
        !surface ||
        !(e.target instanceof Element) ||
        !e.target.closest(".lab-workspace") ||
        e.target.closest("aside,.lab-coach,dialog")
      ) {
        board.move(null);
        return;
      }
      const { rect, matrix, shot } = locationOf(surface);
      const x = (e.clientX - rect.left) / rect.width,
        y = (e.clientY - rect.top) / rect.height;
      if (x < 0 || y < 0 || x > 1 || y > 1) {
        board.move(null);
        return;
      }
      const p = matrix
        ? new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
        : { x, y };
      board.move({
        view: view + (shot ?? ""),
        x: p.x,
        y: p.y,
        world: !!matrix,
        down: !!e.buttons,
      });
    }
    function draw(time: number) {
      frame = requestAnimationFrame(draw);
      if (!layer.current || time - previous < 22) return;
      previous = time;
      const surface = current();
      if (!surface) {
        layer.current.hidden = true;
        return;
      }
      layer.current.hidden = false;
      const { rect, matrix, shot } = locationOf(surface);
      for (const node of layer.current.children) {
        const el = node as HTMLDivElement;
        const cursor = board.pointers.get(el.dataset.peer!);
        el.hidden = true;
        if (
          !cursor ||
          cursor.view !== view + (shot ?? "") ||
          cursor.world !== !!matrix
        )
          continue;
        const p = matrix
          ? new DOMPoint(cursor.x, cursor.y).matrixTransform(matrix)
          : {
              x: rect.left + cursor.x * rect.width,
              y: rect.top + cursor.y * rect.height,
            };
        if (
          p.x < rect.left ||
          p.y < rect.top ||
          p.x > rect.left + rect.width ||
          p.y > rect.top + rect.height
        )
          continue;
        el.hidden = false;
        el.style.transform = "translate3d(" + p.x + "px," + p.y + "px,0)";
        el.style.opacity = cursor.down ? "1" : ".86";
      }
    }
    function down(e: PointerEvent) {
      if (e.target instanceof Element && e.target.closest(".lab-workspace"))
        board.pressing = true;
      move(e);
    }
    function up() {
      if (board.pressing) {
        board.pressing = false;
        board.refresh();
      }
    }
    function clear() {
      up();
      board.move(null);
    }
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", clear);
    window.addEventListener("blur", clear);
    window.addEventListener("focus", up);
    draw(performance.now());
    return () => {
      clear();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", clear);
      window.removeEventListener("blur", clear);
      window.removeEventListener("focus", up);
    };
  }, [board, view]);
  return (
    <div
      ref={layer}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden"
    >
      {peers.map((p) => (
        <div
          hidden
          data-peer={p.tab}
          className="absolute top-0 left-0 text-white transition-transform duration-75 ease-linear"
          key={p.tab}
        >
          <svg width="17" height="21" viewBox="0 0 17 21">
            <path
              d="M1 1 L16 13 L9 14 L5 20Z"
              fill={color(p.tab)}
              stroke="white"
              strokeWidth={1.5}
            />
          </svg>
          <span
            className="ml-3 block max-w-36 truncate rounded-md px-2 py-0.5 text-xs font-medium"
            style={{ background: color(p.tab) }}
          >
            {p.name}
          </span>
        </div>
      ))}
    </div>
  );
}

type Options = {
  room?: Room;
  lesson?: string;
  project: Project;
  view: string;
  replace: (p: Project) => void;
  remote: (p: Project, base: Project, theirs: Project) => void;
};
export function useTogether(props: Options) {
  const { room, lesson, project, view } = props;
  const { data: session, status: auth } = useSession();
  const options = useRef(props);
  const personal = useRef<Project | undefined>(undefined);
  const [board, setBoard] = useState<LiveBoard>();
  const [status, notify] = useState<LiveStatus>();
  const [invitation, invite] = useState("");
  const [busy, wait] = useState(false);
  const [copied, copiedLink] = useState(false);
  const [error, report] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const active = useRef<LiveBoard | undefined>(undefined);
  const storage =
    "commonlab:shared:" + (session?.user?.id ?? "") + ":" + lesson;
  const host = !!status?.manages;
  const key = room ? "class-" + room.id : invitation;
  useLayoutEffect(() => {
    options.current = props;
    board?.edit(project);
  }, [props, project, board]);
  useEffect(() => {
    const hash = location.hash.slice(1);
    const linked = /^together=[a-f0-9-]{36}$/.test(hash) && !room?.id;
    const timer = setTimeout(() => {
      if (!room?.id) {
        let last = "";
        try {
          last = localStorage.getItem(storage) ?? "";
        } catch {}
        invite(linked ? hash.slice(9) : last);
      }
      if (linked && !active.current) dialog.current?.showModal();
    }, 0);
    return () => clearTimeout(timer);
  }, [room?.id, storage]);
  useEffect(() => {
    function protect(e: BeforeUnloadEvent) {
      const live = active.current;
      if (live && !sameContent(live.base, live.local)) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", protect);
    return () => {
      window.removeEventListener("beforeunload", protect);
      active.current?.close();
      active.current = undefined;
    };
  }, []);
  async function start(create: boolean) {
    if (busy || active.current) return;
    const tab = crypto.randomUUID();
    wait(true);
    report("");
    try {
      const state = await togetherRequest(
        create
          ? { op: "create", lesson, workspace: room?.id, tab, project }
          : { op: "join", key, tab },
      );
      if (!dialog.current) return;
      if (
        !state.project ||
        state.project.board !== project.board ||
        (!room && state.lesson !== lesson)
      ) {
        void togetherRequest({ op: "leave", tab, key: state.key }).catch(
          () => {},
        );
        throw Error("Open this invitation from its original template.");
      }
      personal.current = options.current.project;
      const live = new LiveBoard(
        tab,
        state,
        (p, b, t) => options.current.remote(p, b, t),
        notify,
      );
      active.current = live;
      setBoard(live);
      if (!room) {
        invite(state.key);
        if (state.manages)
          try {
            localStorage.setItem(storage, state.key);
          } catch {}
        history.replaceState(
          null,
          "",
          location.pathname + location.search + "#together=" + state.key,
        );
      }
      options.current.replace(state.project);
      if (!create && !state.manages) dialog.current.close();
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function leave(copy = false) {
    if (!personal.current || !board) return;
    if (
      !copy &&
      !sameContent(board.base, board.local) &&
      !confirm(
        "Leave with unsynced changes? Download a copy to keep them before leaving.",
      )
    )
      return;
    const restore = copy ? inMyView(project, project) : personal.current;
    board.close();
    active.current = undefined;
    setBoard(undefined);
    notify(undefined);
    options.current.replace(restore);
    if (!room)
      history.replaceState(null, "", location.pathname + location.search);
    personal.current = undefined;
    report("");
    dialog.current?.close();
  }
  async function changeMode(mode: ShareMode) {
    wait(true);
    report("");
    try {
      await board?.mode(mode);
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const offline =
    status?.state === "offline" ||
    status?.state === "conflict" ||
    status?.state === "ended";
  const label =
    status?.state === "saving"
      ? "Syncing…"
      : status?.state === "offline"
        ? "Reconnecting"
        : status?.state === "conflict"
          ? "Review conflict"
          : status?.state === "ended"
            ? "Session ended"
            : status?.mode === "closed"
              ? "Closed"
              : locked(status)
                ? "View only"
                : "Live";
  const controls = (
    <>
      <button
        aria-label="Work together"
        title="Work together"
        className={
          "studio-btn " +
          (status
            ? offline
              ? "bg-amber-100"
              : "bg-teal-50 text-teal-900"
            : "")
        }
        onClick={() => {
          report("");
          copiedLink(false);
          dialog.current?.showModal();
        }}
      >
        <UsersRound size={16} />
        {status ? (
          <>
            {status.peers.length + 1} · {label}
          </>
        ) : (
          <span className="hidden 2xl:inline">Share</span>
        )}
      </button>
      {board && status && (
        <Cursors board={board} view={view} peers={status.peers} />
      )}
      <dialog
        className="m-auto max-h-[90dvh] w-[min(92vw,420px)] rounded-2xl bg-white p-5 shadow-xl backdrop:bg-black/30"
        ref={dialog}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Work together</h2>
          <button
            className="lab-tool"
            aria-label="Close sharing"
            onClick={() => dialog.current?.close()}
          >
            <X size={16} />
          </button>
        </div>
        <div className="mt-3 space-y-3 text-sm">
          {board && status ? (
            <>
              <p>
                {label} · {status.peers.length + 1} here
              </p>
              {status.peers.map((p) => (
                <div className="flex items-center gap-2" key={p.tab}>
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: color(p.tab) }}
                  />
                  {p.name}
                </div>
              ))}
              {host && (
                <>
                  <label className="flex items-center justify-between gap-3">
                    {room ? "Class members" : "Signed-in people with the link"}
                    <select
                      className="rounded-md border p-2 text-sm"
                      aria-label="Board access"
                      value={status.mode}
                      disabled={busy}
                      onChange={(e) =>
                        void changeMode(e.target.value as ShareMode)
                      }
                    >
                      <option value="edit">Can edit</option>
                      <option value="view">Can view</option>
                      <option value="closed">Closed</option>
                    </select>
                  </label>
                  {status.mode !== "closed" && (
                    <button
                      className="studio-btn bg-teal-50"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(location.href);
                          copiedLink(true);
                        } catch {
                          report("Copy this tab’s address to invite someone.");
                        }
                      }}
                    >
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                      {copied
                        ? "Link copied"
                        : room
                          ? "Copy class link"
                          : "Copy invitation link"}
                    </button>
                  )}
                </>
              )}
              {status.error && (
                <p
                  className="rounded-lg bg-amber-50 p-2 text-amber-900"
                  role="alert"
                >
                  {status.error}
                </p>
              )}
              {status.state === "conflict" && (
                <button
                  className="studio-btn bg-teal-50"
                  onClick={() => board.acceptShared()}
                >
                  Load latest shared version
                </button>
              )}
              <p className="text-xs text-stone-500">
                Edits are shared. Each person chooses a view and runs previews
                independently. Leave to return to your own work.
              </p>
              <div className="flex flex-wrap gap-1">
                <button
                  className="studio-btn"
                  onClick={() =>
                    downloadBlob(
                      new Blob([JSON.stringify(project)], {
                        type: "application/json",
                      }),
                      "commonlab-copy.json",
                    )
                  }
                >
                  <Download size={14} />
                  Download copy
                </button>
                <button
                  className="studio-btn"
                  disabled={busy}
                  onClick={() => {
                    if (
                      confirm(
                        "Replace your personal project with a copy of this shared project?",
                      )
                    )
                      leave(true);
                  }}
                >
                  Keep a copy and leave
                </button>
                <button
                  className="studio-btn bg-stone-100"
                  disabled={busy}
                  onClick={() => leave()}
                >
                  Leave board
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                {room
                  ? "Work on a class board with your educator and classmates."
                  : "Invite others to a shared copy. Signed-in people with the invitation can join."}{" "}
                Your own draft stays separate.
              </p>
              <p className="text-xs leading-5 text-stone-600">
                Participants see your display name, cursor and project edits.
                Live cursors can connect directly between browsers. Chat,
                reflections, screen captures and local clips stay out of the
                shared project.
              </p>
              {auth === "unauthenticated" ? (
                <a
                  className="studio-btn bg-teal-50"
                  href={
                    "/auth/signin?callbackUrl=" +
                    encodeURIComponent(
                      location.pathname + location.search + location.hash,
                    )
                  }
                >
                  Sign in with Commons
                </a>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {key && (
                    <button
                      className="studio-btn bg-teal-50"
                      disabled={busy || !session}
                      onClick={() => start(false)}
                    >
                      {room ? "Join class board" : "Join shared board"}
                    </button>
                  )}
                  {(!room || room.manages) && (
                    <button
                      className="studio-btn bg-[#b8f56d]"
                      disabled={busy || !session}
                      onClick={() => start(true)}
                    >
                      {room
                        ? "Start or resume class board"
                        : "Share a new copy"}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {busy && <LoaderCircle className="animate-spin" size={16} />}
          {error && (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
        </div>
      </dialog>
    </>
  );
  return {
    controls,
    status,
    locked: locked(status),
    active: !!board,
    notice: offline ? status.error : undefined,
  };
}

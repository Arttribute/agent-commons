import { gameStarter, webStarter } from "./artifacts.ts";
import { lessonById } from "./lessons.ts";
import { bind, template, suggestedKit, type Model3D } from "./model.ts";
import {
  projectSchema,
  boards,
  deviceSchema,
  type Project,
  type LabTool,
} from "./project.ts";
import { frontSketch, refineSketch, relief } from "./sketch-design.ts";
import {
  creationSchema,
  type Creation,
  type Surface,
  type Shot,
} from "./studio-schema.ts";
import { normalized, resolveCircuit, withWiring } from "./wiring.ts";

export function isArtifact(
  s: Surface,
): s is "web" | "game" | "video" | "image" | "audio" | "music" {
  return (
    s === "game" ||
    s === "web" ||
    s === "video" ||
    s === "image" ||
    s === "audio" ||
    s === "music"
  );
}
export function activeProject(root: Project): Project {
  switch (root.studio?.open) {
    case "circuit":
      return root.device
        ? { ...root.device, model: root.model, sketch: root.sketch }
        : root;
    case "model":
      return {
        board: "model",
        model: root.model,
        components: [],
        code: "",
        sketch: root.sketch,
      };
    default:
      return root;
  }
}
// Changes in derived workspaces are merged back into one project. The
// assigned board, source program and the student's notes stay where they were.
export function mergeProject(root: Project, next: Project): Project {
  if (root.studio?.open === "model")
    return { ...root, model: next.model, sketch: next.sketch };
  if (root.studio?.open === "circuit" && root.device) {
    const { model, sketch, ...device } = next;
    return { ...root, device: deviceSchema.parse(device), model, sketch };
  }
  return next;
}
export function creationTools(op: Creation): LabTool[] {
  switch (op.target) {
    case "refine":
    case "sketch":
      return ["drawing"];
    case "model":
      return ["design"];
    case "circuit":
      return ["circuit", "code", "design"];
    case "web":
    case "game":
      return ["creative", "code"];
    default:
      return ["creative"];
  }
}
export function guessPlan(
  project: Project,
  request = "",
): NonNullable<Creation["plan"]> {
  const labels = (project.sketch ?? []).map((s) => s.text).join(" ");
  const text = request + " " + labels + " " + (project.model?.name ?? "");
  if (/walk|gait|stride|legs?\b/i.test(text)) return "walk";
  if (
    /car\b|rover|sonar|vehicle|drive|wheel|obstacle|proximity|motor/i.test(text)
  )
    return "rover";
  if (/button|switch/i.test(text)) return "switch";
  if (/pico|dimmer/i.test(text)) return "pico";
  if (/servo|robot|humanoid|hand|wave|character/i.test(text)) return "wave";
  return "blink";
}
function pose(model: Model3D, plan: Creation["plan"]) {
  const legs = model.items.filter((e) => e.shape === "leg");
  let moving = 0;
  return {
    ...model,
    items: model.items.map((e) => {
      if (
        plan === "walk" &&
        (e.shape === "leg" || (!legs.length && /leg|foot/i.test(e.name)))
      ) {
        const reverse = moving++ % 2 === 1;
        const bar = e.shape === "round" && e.pivot?.[0];
        return {
          ...e,
          motion: {
            ...bind(
              "servo",
              "swing",
              bar ? "y" : "x",
              bar && bar > 0 ? !reverse : reverse,
            ),
            neutral: 0.5,
          },
        };
      }
      if (plan === "walk" && /arm/i.test(e.name))
        return {
          ...e,
          motion: {
            ...bind("servo", "swing", "x", e.position[0] > 0),
            neutral: 0.5,
          },
        };
      if (e.motion) return e;
      if (plan === "rover" && /wheel|tyre|tire/i.test(e.name))
        return { ...e, motion: { ...bind("motor", "spin", "x"), drive: true } };
      if (plan === "wave" && /arm|hand|wing/i.test(e.name))
        return { ...e, motion: bind("servo", "swing", "z") };
      if (
        (plan === "blink" || plan === "switch") &&
        (e.shape === "lens" || /light|lamp|led\b/i.test(e.name))
      )
        return { ...e, motion: bind("led", "glow"), luminous: true };
      return e;
    }),
  };
}
export function moveTo(root: Project, open: Surface) {
  return { ...root, studio: { ...root.studio, open } };
}

export function createInStudio(root: Project, request: Creation): Project {
  const op = creationSchema.parse(request);
  const base = root.studio ?? {};
  const selected = root.sketch ?? [];
  const existing =
    base[
      op.target === "refine" ||
      op.target === "sketch" ||
      op.target === "circuit" ||
      op.target === "model"
        ? "open"
        : op.target
    ];
  const title = (
    op.title ||
    (typeof existing === "object" ? existing.title : undefined) ||
    root.model?.name ||
    selected.find((n) => n.text)?.text ||
    "My creation"
  ).slice(0, 80);
  let next: Project;
  switch (op.target) {
    case "refine": {
      const sketch = refineSketch(selected);
      if (JSON.stringify(sketch) === JSON.stringify(selected))
        throw Error("Draw a few strokes first or select a different edit.");
      next = { ...root, sketch };
      break;
    }
    case "sketch": {
      if (!root.model?.items.length)
        throw Error("Make a 3D model to project back to the board.");
      next = { ...root, sketch: frontSketch(root.model) };
      break;
    }
    case "model": {
      const linked = !!root.device || boards[root.board].pins.length > 0;
      const hardware = root.device ?? root;
      const model =
        op.model ??
        (selected.length
          ? relief(selected, title)
          : (root.model ?? template(suggestedKit(hardware.components))));
      next = moveTo(
        { ...root, model },
        linked
          ? root.device
            ? "circuit"
            : "home"
          : root.board === "model"
            ? "home"
            : "model",
      );
      break;
    }
    case "circuit": {
      const physical = boards[root.board].pins.length > 0;
      const plan = op.plan ?? guessPlan(root);
      const starter = lessonById(plan === "walk" ? "wave" : plan)!.starter;
      // A pre-existing board keeps its program and wiring on a view change.
      const hardware: Project = physical
        ? root
        : root.device && !op.plan
          ? root.device
          : starter;
      const wired = normalized(hardware);
      const { issue } = resolveCircuit(withWiring(wired));
      if (issue && !physical && !root.device) throw Error(issue);
      let model =
        op.model ??
        root.model ??
        hardware.model ??
        template(suggestedKit(wired.components));
      if (!model.items.length)
        model = starter.model ?? template(suggestedKit(wired.components));
      model = pose(model, plan);
      if (!physical && plan === "walk" && hardware === starter) {
        wired.code = wired.code
          .replace("arm.write(angle);", "arm.write(65 + angle / 3);")
          .replace("t += 3", "t += 7");
      }
      const {
        components,
        board,
        language,
        library,
        boardAt,
        code,
        blocks,
        wires,
        programs,
      } = wired;
      next = moveTo(
        {
          ...root,
          model,
          ...(physical
            ? {}
            : {
                device: {
                  components,
                  board,
                  language,
                  library,
                  boardAt,
                  code,
                  blocks,
                  wires,
                  programs,
                },
              }),
        },
        physical ? "home" : "circuit",
      );
      break;
    }
    case "web":
    case "game": {
      const source =
        op.source ??
        base[op.target]?.source ??
        (op.target === "web" ? webStarter : gameStarter);
      next = {
        ...root,
        studio: { ...base, open: op.target, [op.target]: { title, source } },
      };
      break;
    }
    case "audio":
    case "music": {
      const narration =
        base.video?.shots
          .map((s) => s.caption)
          .filter(Boolean)
          .join(" ") ||
        selected
          .map((e) => e.text)
          .filter(Boolean)
          .join(". ");
      const body =
        op.prompt ??
        base[op.target]?.prompt ??
        (op.target === "audio"
          ? narration || title
          : "Instrumental score for " + title + ". " + narration);
      next = {
        ...root,
        studio: {
          ...base,
          open: op.target,
          [op.target]: { title, prompt: body.slice(0, 2400) },
        },
      };
      break;
    }
    case "image": {
      next = {
        ...root,
        studio: {
          ...base,
          open: "image",
          image: {
            title,
            prompt:
              op.prompt ??
              base.image?.prompt ??
              "Create a realistic image that keeps the subject, pose, composition and proportions of this reference. Natural light, detailed materials and a coherent setting.",
          },
        },
      };
      break;
    }
    case "video": {
      const shots: Shot[] = op.shots?.map(({ ids, reuse, ...rest }) => {
        const previous = reuse ? base.video?.shots[reuse - 1] : undefined;
        if (reuse && !previous) throw Error("Unknown storyboard frame.");
        const drawing = ids
          ? selected.filter((n) => ids.includes(n.id))
          : previous?.sketch;
        if (ids && drawing?.length !== ids.length)
          throw Error("Unknown storyboard selection.");
        const sketch = drawing?.map((e) => ({
          ...e,
          from: drawing.some((a) => a.id === e.from) ? e.from : null,
          to: drawing.some((a) => a.id === e.to) ? e.to : null,
        }));
        return { ...previous, ...rest, sketch };
      }) ??
        base.video?.shots ?? [{ caption: title, seconds: 3 }];
      next = {
        ...root,
        studio: {
          ...base,
          open: "video",
          video: {
            title,
            prompt:
              op.prompt ??
              base.video?.prompt ??
              "Animate the subject in the reference, preserving its design. Follow the storyboard in order.",
            shots,
          },
        },
      };
      break;
    }
  }
  return projectSchema.parse(next);
}

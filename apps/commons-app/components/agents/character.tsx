"use client";

import { useEffect, useRef, useState } from "react";
import type { Presence } from "@agent-commons/sdk/presence";
import type { Agent, Phase, View } from "@/lib/commons-motion/agent";
import { avatarSide, avatarView, motionLook, type AvatarSide, type Character } from "@/lib/agent-look";
import { cn } from "@/lib/utils";

type Drawing = { agent: Agent; follow: typeof import("@/lib/commons-motion/follow").follow };

export function CharacterCanvas({ look, view = avatarView(look), facing = avatarSide(look), live = true, stage,
  voice = false, phase = "idle", className, interactive = false, approval = false }: {
  look: Character;
  view?: View;
  facing?: AvatarSide;
  live?: boolean;
  stage?: Presence;
  voice?: boolean;
  phase?: Phase;
  className?: string;
  interactive?: boolean;
  approval?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawing, setDrawing] = useState<Drawing>();
  const initial = useRef({ look, view, facing, live });
  useEffect(() => {
    const node = canvas.current;
    if (!node || !node.getContext("2d")) return;
    let stopped = false;
    let agent: Agent | undefined;
    void Promise.all([import("@/lib/commons-motion/agent"), import("@/lib/commons-motion/follow")]).then(([motion, { follow }]) => {
      if (stopped) return;
      const { look, view, facing, live } = initial.current;
      agent = new motion.Agent(node, { view, facing, live, look: motionLook(look), sleepAfter: 0 });
      setDrawing({ agent, follow });
    });
    return () => { stopped = true; agent?.destroy(); };
  }, []);
  useEffect(() => {
    if (!drawing) return;
    const { agent } = drawing;
    if (initial.current.look === look) return;
    initial.current.look = look;
    const next = motionLook(look);
    if (interactive && !agent.reduced) agent.tryOn(next);
    else agent.setLook(next);
  }, [drawing, look, interactive]);
  useEffect(() => { drawing?.agent.setView(view); }, [drawing, view]);
  useEffect(() => {
    // The animated turn passes through a straight-on pose. Switch sides directly.
    if (drawing && facing !== drawing.agent.facing) drawing.agent.setFacing(facing, true);
  }, [drawing, facing]);
  useEffect(() => {
    if (!drawing) return;
    const { agent } = drawing;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => agent.setLive(live && !media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [drawing, live]);
  useEffect(() => {
    if (!drawing) return;
    if (stage) return drawing.follow(drawing.agent, stage, voice);
    drawing.agent.setPhase(phase);
    if (approval) drawing.agent.askApproval();
    return () => drawing.agent.askEnd();
  }, [drawing, phase, approval, stage, voice]);
  return (
    <canvas ref={canvas} aria-hidden="true" className={cn("block h-full w-full", className)}
      onPointerMove={interactive ? (e) => drawing?.agent.lookAtPoint(e.clientX, e.clientY) : undefined}
      onPointerLeave={interactive ? () => drawing?.agent.lookAt(null) : undefined}
      onClick={interactive ? () => drawing?.agent.winkNow() : undefined} />
  );
}

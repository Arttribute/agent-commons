import { CodeLab } from "@/components/code-lab/code-lab";
import { lessonById, lessons } from "@/lib/code-lab/lessons";

export const metadata = {
  title: "Robotics, 3D design & code lab",
  description:
    "Design a 3D model, build a virtual circuit, run Arduino sketches and explore MicroPython or JavaScript in CommonLab.",
};

export default async function LabsPage({
  searchParams,
}: {
  searchParams: Promise<{ lesson?: string; view?: string }>;
}) {
  const params = await searchParams;
  const lesson = lessonById(params.lesson) ?? lessons[0];
  return (
    <CodeLab
      key={lesson.id}
      lesson={lesson}
      start3D={params.view === "3d" || lesson.id === "wave"}
    />
  );
}

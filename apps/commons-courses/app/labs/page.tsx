import { CodeLab } from "@/components/code-lab/code-lab";
import { lessonById, lessons } from "@/lib/code-lab/lessons";

export const metadata = {
  title: "Robotics & code lab",
  description:
    "Build a virtual circuit, run Arduino sketches and explore MicroPython or JavaScript in CommonLab.",
};

export default async function LabsPage({
  searchParams,
}: {
  searchParams: Promise<{ lesson?: string }>;
}) {
  const lesson = lessonById((await searchParams).lesson) ?? lessons[0];
  return <CodeLab key={lesson.id} lesson={lesson} />;
}

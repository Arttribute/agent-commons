import { CodeLab } from "@/components/code-lab/code-lab";

export const metadata = { title: "Class code lab" };
export default async function ClassLabPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CodeLab key={id} workspaceId={id} />;
}

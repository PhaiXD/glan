import { NotebookWorkspace } from "@/components/workspace/NotebookWorkspace";

export default async function NotebookPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  return <NotebookWorkspace id={id} />;
}

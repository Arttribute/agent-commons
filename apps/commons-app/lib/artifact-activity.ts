import type { StreamActivity } from "@/context/AgentContext";

const labels = new Map<string, [string, string, string]>([
  ["showInChat", ["Preparing controls", "Controls ready", "Couldn’t show controls"]],
  ["prepareConnector", ["Checking access", "Checked access", "Couldn’t check access"]],
  ["searchLibraryArtifacts", ["Searching the Library", "Searched the Library", "Library search failed"]],
  ["readUploadedFile", ["Reading the file", "Read the file", "Couldn’t read the file"]],
  ["searchUploadedFile", ["Searching the file", "Searched the file", "File search failed"]],
  ["getCanvasProject", ["Checking this version", "Checked this version", "Couldn’t check this version"]],
  ["annotateCanvas", ["Adding a note", "Added a note", "Couldn’t add a note"]],
  ["updateCanvasNotes", ["Updating notes", "Updated notes", "Couldn’t update notes"]],
  ["addCanvasVersion", ["Saving the new version", "Saved the new version", "Couldn’t save the version"]],
  ["analyzeMedia", ["Reviewing media", "Reviewed media", "Couldn’t review media"]],
  ["designArtifact", ["Working on the design", "Worked on the design", "Couldn’t update the design"]],
  ["editMedia", ["Editing media", "Edited media", "Media edit failed"]],
  ["generateMedia", ["Creating media", "Created media", "Couldn’t create media"]],
  ["listMediaModels", ["Checking available models", "Checked models", "Couldn’t check models"]],
  ["readCodeProject", ["Reading project files", "Read project files", "Couldn’t read project files"]],
  ["createCodeProject", ["Creating the project", "Created the project", "Couldn’t create the project"]],
  ["writeCodeProjectFiles", ["Updating project files", "Updated project files", "Couldn’t update project files"]],
  ["testCodeProject", ["Testing the project", "Tested the project", "Project tests failed"]],
]);

// Share a display format between streaming and history. Keep the original
// payload for cards, approval buttons and the computer inspector.
export function displayActivity(activity: StreamActivity): StreamActivity {
  const name = activity.toolName ?? "";
  const copy = labels.get(name) ?? (/^create\w*File$/.test(name)
    ? ["Creating a file", "Created a file", "Couldn’t create the file"]
    : undefined);
  if (copy) {
    const index = activity.status === "failed" ? 2 : activity.status === "completed" ? 1 : 0;
    return { ...activity, title: copy[index], detail: undefined };
  }
  const detail = activity.detail;
  if (detail && (typeof detail !== "string" || /^\s*[\[{]|\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b|https?:\/\/\S+\?\S+/i.test(detail))) {
    return { ...activity, detail: undefined };
  }
  return activity;
}

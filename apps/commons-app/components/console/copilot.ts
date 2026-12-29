import type { ConversationStarter } from "@/lib/conversation-starters";
import type { Project, Workspace } from "./context";
import type { PlayId } from "./play/kinds";

type Selection = {
  pathname: string;
  view: string | null;
  moving: boolean;
  workspace?: Pick<Workspace, "name" | "permissions" | "role">;
  project?: Pick<Project, "name" | "environment">;
};

const ask = (label: string, prompt: string): ConversationStarter => ({ label, prompt });

const firstCall = ask("Make my first API call", "Show me a minimal Agent Commons API request in curl. Read the key from an environment variable and show me how to check the response.");
const chooseModel = ask("Choose a model", "Ask what my app needs, then help me compare suitable models by quality, speed and price.");
const estimate = ask("Estimate API costs", "Help me estimate monthly API costs. Ask for my model, expected traffic and typical request size, then show the calculation.");
const debug = ask("Debug a failed request", "Walk me through a failed API request in Logs. Start with the status code and a redacted error message.");
const unauthorized = ask("Fix a 401 error", "Help me troubleshoot a 401 response. Show me how to check my key, project and authorization header without sharing any secrets.");
const throttled = ask("Handle a 429 error", "How can I tell whether I hit a request or concurrency limit? Show me how to handle retries safely.");
const credits = ask("Compare credits and money", "What can workspace credits pay for? Explain how model access and concurrent calls differ when the money balance is zero.");
const transfer = ask("Plan a project move", "Before I move a project to another workspace, what should I check about billing, API keys, agents and access? Walk me through the move preview.");
const roles = ask("Compare team roles", "Compare the developer workspace roles. Which one gives a teammate just enough access for their task?");
const budget = ask("Set a spending limit", "Walk me through setting a project budget and explain what my app will experience when it reaches the limit.");
const keyPermissions = ask("Choose key permissions", "Ask which endpoints my app calls, then help me choose the minimum permissions for its API key.");

const playgrounds = {
  chat: ["Chat", "Compare two models", "Help me design a repeatable test to compare two chat models on the same prompt."],
  images: ["Images", "Improve an image prompt", "Help me refine an image prompt. Ask about the subject, composition and style."],
  video: ["Video", "Plan a video request", "Help me describe the shot, camera motion and duration for a video request."],
  speech: ["Voice and music", "Choose an audio model", "Help me choose a model for speech, transcription or music and explain the inputs it needs."],
  live: ["Live call", "Reduce voice latency", "Help me measure and reduce the delay before a live voice reply starts."],
  presence: ["Presence", "Animate a character", "Show me how to follow a live call or a streamed run with the Presence SDK."],
  checks: ["Checks", "Write a yes or no check", "Help me turn a rule into a clear yes or no check with positive and negative test cases."],
  agents: ["Agents", "Continue an agent session", "Show me how to keep an agent conversation going across API calls using its session ID."],
  computers: ["Computers", "Connect an agent computer", "Walk me through using an agent computer and checking that it is ready before sending a command."],
  storage: ["Storage", "Upload a private file", "Show me how to upload a private file and use it in a request without making it public."],
} satisfies Record<PlayId, [string, string, string]>;

function screen(title: string, greeting: string, ...conversationStarters: ConversationStarter[]) {
  return { title, greeting, conversationStarters, workspacePage: false };
}

function workspaceScreen(...args: Parameters<typeof screen>) {
  return { ...screen(...args), workspacePage: true };
}

// Only known pages and tabs become model context. Query text, request bodies,
// identifiers and credentials never belong in the greeting or the selection.
function welcome({ pathname, view, moving, workspace, project }: Selection) {
  const [, , section, detail] = pathname.split("/");
  switch (section) {
    case "start":
      return screen("Get started", "Ready for your first API call?", firstCall, keyPermissions,
        ask("Set up the SDK", "Help me install the Agent Commons SDK and make a small test request in my language."), unauthorized);
    case "keys":
      return screen("API keys", "Need help with API keys?",
        workspace?.permissions.includes("keys.create")
          ? ask("Create an API key", "Walk me through creating a project API key and storing it securely on my server.")
          : ask("Request key access", "Who can give me access to API keys for this project, and which role should I request?"),
        keyPermissions, unauthorized,
        ask("Rotate a key safely", "Give me a checklist for rotating a production API key without interrupting traffic."));
    case "models":
      return detail
        ? screen("Model details", "How will you use this model?",
            ask("Show a sample request", "Show me a minimal API request for the model on this page. Use an environment variable for the key."),
            ask("Check model requirements", "What inputs and access does this model require? Help me check the model page for any restrictions."),
            estimate, chooseModel)
        : screen("Models", "Which model fits your app?", chooseModel,
            ask("Compare model prices", "Help me compare the cost of two models for the same workload."),
            ask("Explain model access", "Explain the model access labels and when I need my own provider key."), firstCall);
    case "play": {
      const [tab, label, prompt] = Object.hasOwn(playgrounds, detail) ? playgrounds[detail as PlayId] : playgrounds.chat;
      return screen(`Playground · ${tab}`, "What would you like to test?", ask(label, prompt),
        ask("Turn a test into code", `Help me turn a ${tab} Playground example into an API request. Ask for my programming language and any missing settings.`),
        debug, estimate);
    }
    case "logs":
      if (workspace && !workspace.permissions.includes("logs.read")) return workspaceScreen("Logs", "Need access to logs?",
        ask("Request log access", "What role do I need to view logs in this workspace, and who can change my access?"), roles);
      if (view === "agents") return workspaceScreen("Logs · Agents", "Which agent run needs help?",
        ask("Trace an agent session", "Help me check the selected workspace and find an agent session and its tool calls in Logs."),
        ask("Debug a failed tool", "Help me narrow down a failed agent tool call. Ask for a redacted error and the tool name."),
        ask("Find a slow tool", "How can I compare tool durations with the agent's total response time?"));
      if (view === "workflows") return workspaceScreen("Logs · Workflows", "Where did the workflow stop?",
        ask("Find a failed step", "Help me find a failed run in the selected workspace and identify the first failed step in Workflow logs."),
        ask("Check for an approval", "How do I tell whether a workflow is waiting for approval or has failed?"),
        ask("Plan a safe retry", "Help me check which steps finished and avoid repeating side effects before retrying a workflow."));
      return screen("Logs · API requests", "Which request needs help?", debug, unauthorized, throttled,
        ask("Trace a slow request", "Which timing fields should I check in Logs to isolate a slow API request?"));
    case "usage":
      if (view === "spending") return screen("Usage · Spending", "What’s driving your costs?",
        ask("Investigate a cost spike", "How do I compare spending by model and time period to find the cause of a spike?"), estimate, budget);
      if (view === "people") return screen("Usage · People", "How is your app being used?",
        ask("Read the usage report", "Explain how to compare usage across people without sharing personal data."),
        ask("Plan per-user limits", "How do I set a fair allowance for each person using my app?"), estimate);
      return screen("Usage · Traffic", "What changed in your traffic?",
        ask("Read the traffic charts", "Help me interpret request volume, latency and error rate over the same time period."),
        ask("Investigate an error spike", "How can I narrow down an increase in errors using Usage and Logs?"), estimate);
    case "limits":
      return screen("Limits", "Which limit is affecting you?",
        ask("Explain rate limits", "Explain requests per minute and concurrent requests using an example from a busy app."), throttled, budget);
    case "projects":
      return workspaceScreen("Projects", "How can I help with projects?",
        ask("Set up a project", "Walk me through creating a developer project and choosing its environment."), transfer,
        ask("Separate test and live traffic", "How should I separate development and production API keys, usage and budgets?"), roles);
    case "credits":
      return screen("App credits", "How should app credits work?",
        ask("Plan an allowance", "Help me choose a starting credit allowance for each person in my app."),
        ask("Explain refills", "Explain how app credit refills and expiry work with a simple example."),
        ask("Compare credit balances", "How do the credits I give people in my app relate to my workspace balance?"));
    case "team":
      return workspaceScreen("Team", "Who needs access?", roles,
        ask("Invite a teammate", "Walk me through inviting someone to this workspace and choosing a role."),
        ask("Review team access", "Give me a checklist for reviewing access to projects, keys and billing."));
    case "billing":
      if (view === "prices") return workspaceScreen("Billing · Prices", "What will your app cost?", estimate,
        ask("Read the price table", "How do I turn the units on the Prices tab into the cost of a single request?"), credits);
      return workspaceScreen("Billing · Balance", "Need help with billing?", credits,
        ask("Explain a charge", "How can I match a workspace charge to a project's usage? Tell me which non-sensitive figures to compare."),
        estimate, transfer);
    case "settings":
      if (view === "workspace") return workspaceScreen("Workspace settings", "What’s changing in your workspace?", roles, transfer,
        ask("Hand over ownership", "What should I review before handing over ownership of a workspace?"));
      if (view === "activity" && workspace?.permissions.includes("activity.read")) return workspaceScreen("Settings · Activity", "Looking into a change?",
        ask("Read the activity record", "Show me how to use the activity record to find out when an access change happened."), roles, transfer);
      if (moving && project && workspace?.permissions.includes("projects.manage")) return screen("Move project", "Ready to review the move?", transfer, credits,
        ask("Check agent dependencies", "Which agents should move with this project? Explain how to spot dependencies on other projects in the preview."));
      return screen("Project settings", "What’s changing in your project?", transfer,
        ask("Choose an environment", "Explain development, staging and production for a developer project."), budget);
    default:
      if (workspace && !project) return screen("Home", "Ready to set up your app?",
        workspace.permissions.includes("projects.create")
          ? ask("Create my first project", "Walk me through creating my first developer project in this workspace.")
          : ask("Get project access", "How do I get access to a developer project in this workspace?"), chooseModel, estimate);
      return screen("Home", "How can I help with the API?", firstCall, chooseModel, debug, estimate);
  }
}

export function developerCopilot(selection: Selection) {
  const { pathname, project, workspace } = selection;
  const { title, greeting, conversationStarters, workspacePage } = welcome(selection);
  const activeProject = workspacePage ? undefined : project;
  const name = activeProject?.name || workspace?.name;
  const section = pathname === "/developers/logs" && workspacePage ? title : title.split(" · ")[0];
  return {
    pathname,
    subtitle: name ? `${section} · ${name}` : title,
    welcome: { greeting, conversationStarters },
    context: {
      routeName: `Developers · ${title}`,
      developer: {
        workspace: workspace?.name,
        role: workspace?.role,
        project: activeProject?.name,
        environment: activeProject?.environment,
      },
    },
  };
}

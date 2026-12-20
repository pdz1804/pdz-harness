import { derive, listIssues } from "../track.mjs";

// The board mirrors the issues, one way. Losing it, or never having it, loses no information.
export const COLUMNS = [
  { name: "Todo", color: "GRAY" },
  { name: "Blocked", color: "RED" },
  { name: "In Progress", color: "YELLOW" },
  { name: "In Review", color: "PURPLE" },
  { name: "Done", color: "GREEN" },
];
const COLUMN_OF = { ready: "Todo", human: "Todo", "needs-detail": "Blocked", blocked: "Blocked", "in-progress": "In Progress", review: "In Review", done: "Done" };

export const VIEWS = [
  { name: "Flow", layout: "board" },
  { name: "All work", layout: "table" },
  { name: "Waiting on a person", layout: "table", filter: 'label:"human-only","status:blocked","status:needs-detail"' },
];

const SCOPE_HINT = "gh auth refresh -s project";
const OPTIONS_MUTATION = (options) =>
  `mutation($field:ID!){updateProjectV2Field(input:{fieldId:$field,singleSelectOptions:[${options.map((o) => `{name:${JSON.stringify(o.name)},color:${o.color},description:""}`).join(",")}]}){projectV2Field{... on ProjectV2SingleSelectField{id}}}}`;

export function board({ gh, title, config }) {
  const [owner, name] = gh.text(["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).trim().split("/");
  const wanted = title ?? `${name} delivery`;
  let projects;
  try {
    projects = gh.json(["project", "list", "--owner", owner, "--format", "json", "--limit", "100"]).projects;
  } catch (e) {
    if (!/scope/i.test(e.message)) throw e;
    return { status: "blocked", title: "the board was skipped; everything else works without it", reasons: [`your GitHub token may not read projects. Run "${SCOPE_HINT}" yourself, then this command again`] };
  }

  const lines = [];
  let project = projects.find((p) => (config?.project ? p.number === config.project : p.title === wanted));
  const created = !project;
  if (created) {
    project = gh.json(["project", "create", "--owner", owner, "--title", wanted, "--format", "json"]);
    gh.text(["project", "link", String(project.number), "--owner", owner, "--repo", `${owner}/${name}`]);
    lines.push(`created project #${project.number} "${wanted}"`);
  }

  const fieldList = () => gh.json(["project", "field-list", String(project.number), "--owner", owner, "--format", "json"]).fields;
  let field = fieldList().find((f) => f.name === "Status");
  if (!field) return { status: "blocked", title: "the project has no Status field", reasons: ['add a single-select field named "Status", then run again'] };
  const itemList = () => gh.json(["project", "item-list", String(project.number), "--owner", owner, "--format", "json", "--limit", "500"]).items;
  // A run that died half way leaves an empty board with GitHub's three default columns: finish it.
  const defaults = field.options.map((o) => o.name).join() === "Todo,In Progress,Done";
  const fresh = created || (defaults && itemList().length === 0);
  if (COLUMNS.some((c) => !field.options.some((o) => o.name === c.name))) {
    // Replacing the options clears every item's status, so it is only done on a board nobody has used.
    if (!fresh) return { status: "blocked", title: "the board's columns differ", reasons: [`add the missing Status options by hand: ${COLUMNS.map((c) => c.name).join(", ")}`] };
    gh.graphql(OPTIONS_MUTATION(COLUMNS), { field: field.id });
    field = fieldList().find((f) => f.name === "Status");
  }

  if (fresh) {
    const account = gh.json(["api", `users/${owner}`]);
    const base = account.type === "Organization" ? `orgs/${owner}` : `users/${account.id}`;
    for (const v of VIEWS) {
      try {
        const args = ["api", "--method", "POST", `${base}/projectsV2/${project.number}/views`, "-f", `name=${v.name}`, "-f", `layout=${v.layout}`];
        if (v.filter) args.push("-f", `filter=${v.filter}`);
        gh.text(args);
        lines.push(`view "${v.name}"`);
      } catch (e) {
        lines.push(`view "${v.name}" was not created, add it by hand: ${e.message.split("\n")[0].slice(0, 160)}`);
      }
    }
  }

  const issues = listIssues(gh, undefined, "number,title,state,body,labels,milestone,url").filter((i) => (i.body ?? "").includes("<!-- pdz-task:"));
  const prs = gh.json(["pr", "list", "--state", "open", "--limit", "200", "--json", "number,isCrossRepository,closingIssuesReferences,body"]);
  const states = new Map(derive(issues, prs, `${owner}/${name}`).map((r) => [r.number, r.state]));
  const items = itemList();
  let moved = 0;
  for (const issue of issues) {
    const column = COLUMN_OF[states.get(issue.number) ?? (issue.state === "CLOSED" ? "done" : "in-progress")];
    let item = items.find((x) => x.content?.number === issue.number && x.content?.repository === `${owner}/${name}`);
    if (!item) item = gh.json(["project", "item-add", String(project.number), "--owner", owner, "--url", issue.url, "--format", "json"]);
    if (item.status === column) continue;
    gh.text(["project", "item-edit", "--id", item.id, "--project-id", project.id, "--field-id", field.id, "--single-select-option-id", field.options.find((o) => o.name === column).id]);
    moved++;
  }
  lines.push(`${issues.length} issue(s) on the board, ${moved} moved`);
  return { status: "ok", title: `board "${project.title}" matches the issues`, lines };
}

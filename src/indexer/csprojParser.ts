import { XMLParser } from "fast-xml-parser";

export interface CsprojInfo {
  name: string; // file name without extension
  dir: string; // POSIX dir of the csproj
  path: string; // POSIX path to the csproj
  projectType: string; // aspnetcore | azurefunctions | classlibrary | console | test | unknown
  projectRefs: string[]; // resolved POSIX paths to referenced csproj files
}

function asArray<T>(v: T | T[] | undefined): T[] {
  if (v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

// Resolve a (possibly Windows-style) relative include against a base dir, POSIX output.
function resolveRef(baseDir: string, include: string): string {
  const norm = include.replace(/\\/g, "/");
  const parts = (baseDir + "/" + norm).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") out.pop();
    else out.push(p);
  }
  return "/" + out.join("/");
}

export function parseCsproj(path: string, dir: string, xml: string): CsprojInfo {
  const name = (path.split("/").pop() || path).replace(/\.csproj$/i, "");
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
  });

  let projectType = "classlibrary";
  const projectRefs: string[] = [];

  try {
    const doc = parser.parse(xml);
    const project = doc.Project ?? {};
    const sdk: string = (project["@_Sdk"] || "").toString();
    if (/Microsoft\.NET\.Sdk\.Web/i.test(sdk)) projectType = "aspnetcore";

    const itemGroups = asArray<any>(project.ItemGroup);
    const packageRefs: string[] = [];
    for (const ig of itemGroups) {
      for (const pr of asArray<any>(ig.ProjectReference)) {
        const inc = pr["@_Include"];
        if (inc) projectRefs.push(resolveRef(dir, inc));
      }
      for (const pk of asArray<any>(ig.PackageReference)) {
        const inc = pk["@_Include"];
        if (inc) packageRefs.push(inc.toString());
      }
    }

    if (packageRefs.some((p) => /Microsoft\.Azure\.Functions\.Worker/i.test(p)))
      projectType = "azurefunctions";
    else if (packageRefs.some((p) => /Microsoft\.NET\.Sdk\.Functions/i.test(p)))
      projectType = "azurefunctions";
    else if (
      packageRefs.some((p) => /xunit|nunit|MSTest|Microsoft\.NET\.Test\.Sdk/i.test(p))
    )
      projectType = "test";

    const outputType = asArray<any>(project.PropertyGroup)
      .map((pg) => pg.OutputType)
      .find((x) => x);
    if (projectType === "classlibrary" && /Exe/i.test((outputType || "").toString()))
      projectType = "console";
  } catch {
    // leave defaults
  }

  return { name, dir, path, projectType, projectRefs };
}

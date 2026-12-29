/**
 * What a file in the code editor is, for its icon and the status line: its language by its extension, and the files
 * people know by name (Dockerfile, package.json). The colours are the ones VS Code's own file icons use, a tone each
 * (`--fi-*` in styles/base.css). Pure, so Vitest checks it.
 */

export type FileTone = "blue" | "yellow" | "red" | "purple" | "green" | "orange" | "pink" | "grey";

export type FileMark =
  | "python"
  | "javascript"
  | "typescript"
  | "react"
  | "json"
  | "yaml"
  | "markdown"
  | "html"
  | "css"
  | "sass"
  | "vue"
  | "svelte"
  | "shell"
  | "docker"
  | "go"
  | "rust"
  | "ruby"
  | "java"
  | "kotlin"
  | "scala"
  | "csharp"
  | "php"
  | "c"
  | "cpp"
  | "lua"
  | "perl"
  | "swift"
  | "r"
  | "terraform"
  | "graphql"
  | "notebook"
  | "toml"
  | "npm"
  | "git"
  | "gradle"
  | "maven"
  | "database"
  | "table"
  | "settings"
  | "text"
  | "image"
  | "pdf"
  | "archive"
  | "binary"
  | "lock"
  | "file";

/** A file's icon, its colour, and its kind in words. */
export interface FileLook {
  mark: FileMark;
  tone: FileTone;
  label: string;
}

const LOOKS: Record<FileMark, [FileTone, string]> = {
  python: ["blue", "Python"],
  javascript: ["yellow", "JavaScript"],
  typescript: ["blue", "TypeScript"],
  react: ["blue", "React"],
  json: ["yellow", "JSON"],
  yaml: ["purple", "YAML"],
  markdown: ["blue", "Markdown"],
  html: ["orange", "HTML"],
  css: ["blue", "CSS"],
  sass: ["pink", "Sass"],
  vue: ["green", "Vue"],
  svelte: ["red", "Svelte"],
  shell: ["green", "Shell script"],
  docker: ["blue", "Docker"],
  go: ["blue", "Go"],
  rust: ["grey", "Rust"],
  ruby: ["red", "Ruby"],
  java: ["red", "Java"],
  kotlin: ["purple", "Kotlin"],
  scala: ["red", "Scala"],
  csharp: ["blue", "C#"],
  php: ["purple", "PHP"],
  c: ["blue", "C"],
  cpp: ["blue", "C++"],
  lua: ["blue", "Lua"],
  perl: ["blue", "Perl"],
  swift: ["orange", "Swift"],
  r: ["blue", "R"],
  terraform: ["purple", "Terraform"],
  graphql: ["pink", "GraphQL"],
  notebook: ["orange", "Notebook"],
  toml: ["grey", "TOML"],
  npm: ["red", "npm"],
  git: ["orange", "Git"],
  gradle: ["blue", "Gradle"],
  maven: ["red", "Maven"],
  database: ["pink", "SQL or a database"],
  table: ["green", "Table"],
  settings: ["grey", "Settings"],
  text: ["grey", "Text"],
  image: ["purple", "Picture"],
  pdf: ["red", "PDF"],
  archive: ["grey", "Archive"],
  binary: ["grey", "Compiled"],
  lock: ["grey", "Lock file"],
  file: ["grey", "File"],
};

const MARK_OF_EXTENSION = new Map<string, FileMark>();
const MARK_OF_NAME = new Map<string, FileMark>();

function endings(mark: FileMark, extensions: string): void {
  for (const extension of extensions.split(" ")) MARK_OF_EXTENSION.set(extension, mark);
}

function names(mark: FileMark, files: string): void {
  for (const file of files.split(" ")) MARK_OF_NAME.set(file, mark);
}

endings("python", "py pyi pyw pyx");
endings("javascript", "js mjs cjs");
endings("typescript", "ts mts cts");
endings("react", "jsx tsx");
endings("json", "json jsonl ndjson json5 jsonc map");
endings("yaml", "yaml yml");
endings("markdown", "md mdx rst");
endings("html", "html htm xhtml xml xsd xsl j2 jinja jinja2");
endings("css", "css less");
endings("sass", "scss sass");
endings("vue", "vue");
endings("svelte", "svelte");
endings("shell", "sh bash zsh fish bat cmd ps1");
endings("go", "go");
endings("rust", "rs");
endings("ruby", "rb gemspec");
endings("java", "java jar class");
endings("kotlin", "kt kts");
endings("scala", "scala");
endings("csharp", "cs csproj sln");
endings("php", "php");
endings("c", "c h");
endings("cpp", "cc cpp cxx hpp");
endings("lua", "lua");
endings("perl", "pl pm");
endings("swift", "swift");
endings("r", "r rmd");
endings("terraform", "tf tfvars hcl");
endings("graphql", "graphql gql");
endings("notebook", "ipynb");
endings("toml", "toml");
endings("gradle", "gradle");
endings("database", "sql db sqlite sqlite3");
endings("table", "csv tsv psv parquet xlsx xls");
endings("settings", "ini cfg conf env properties editorconfig");
endings("text", "txt log in");
endings("image", "png jpg jpeg gif webp svg ico bmp");
endings("pdf", "pdf");
endings("archive", "zip tar gz tgz bz2 xz whl egg 7z zst");
endings("binary", "so dll dylib pyd pyc exe bin wasm o a node");
endings("lock", "lock");

names("docker", "dockerfile .dockerignore docker-compose.yml docker-compose.yaml compose.yml compose.yaml");
names("npm", "package.json package-lock.json .npmrc");
names("git", ".gitignore .gitattributes .gitmodules");
names("maven", "pom.xml");
names("shell", "makefile bootstrap");
names("ruby", "gemfile rakefile");
names("text", "license copying authors notice record metadata wheel installer");

/** A path's icon, colour and kind: 'app/etl.py' -> Python in blue, 'Dockerfile' -> Docker. */
export function fileLook(path: string): FileLook {
  const name = (path.split("/").pop() ?? path).toLowerCase();
  const extension = name.includes(".") ? (name.split(".").pop() ?? "") : "";
  const mark = MARK_OF_NAME.get(name) ?? MARK_OF_EXTENSION.get(extension) ?? "file";
  const [tone, label] = LOOKS[mark];
  return { mark, tone, label };
}

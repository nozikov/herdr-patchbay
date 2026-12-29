const MADE_AGAIN = ["node_modules", "build", "dist", "target", "coverage", "venv", ".venv", ".gradle", ".angular", ".next", ".nuxt", ".turbo", ".cache", ".build", "Pods",
  "DerivedData", "__pycache__"];
const NAMES = [".env*", ".npmrc", ".netrc", "id_rsa*", "id_ed25519*", "id_ecdsa*", "credentials*", "secret*", "service-account*", "serviceAccount*", "keystore.properties",
  "*.pem", "*.key", "*.p8", "*.p12", "*.pfx", "*.jks", "*.keystore", "*.kdbx", "*.ppk", "*.mobileprovision", "*.tfstate*", "*.tfvars",
  "*.db", "*.db3", "*.sqlite*", "*.mdb", "*.dump", "*.sql", "*.sql.gz"];
const SAMPLE = /\.(example|sample|template|dist)$|(^|\/)thumbs\.db$/i;

const madeAgain = new Set(MADE_AGAIN);
const isMadeAgain = (path) => path.split("/").some((part) => madeAgain.has(part));

export const valuableArgs = (path) => ["-C", path, "ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--", ...NAMES.map((name) => `:(glob,icase)**/${name}`)];
export const innerRepoArgs = (path) => [path, "-mindepth", "2", "(", ...MADE_AGAIN.flatMap((name, i) => [...(i ? ["-o"] : []), "-name", name]), ")", "-prune", "-o", "-name", ".git", "-print"];

export const valuableAmong = (listed) => listed.split("\0").map((file) => file.replace(/\/$/, "")).filter((file) => file && !isMadeAgain(file) && !SAMPLE.test(file)).sort()[0] ?? null;
export const innerRepoOf = (listed, path) => listed.split("\n").filter(Boolean).map((git) => git.slice(path.length + 1).replace(/\/\.git$/, "")).sort()[0] ?? null;

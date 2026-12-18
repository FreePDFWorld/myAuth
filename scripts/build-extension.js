const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const root = path.resolve(__dirname, "..");

function rmrf(target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function run(cmd) {
  execSync(cmd, { cwd: root, stdio: "inherit" });
}

function packageTarget(target) {
  const manifestMap = {
    chrome: "manifest-chrome.json",
    edge: "manifest-edge.json",
  };
  const manifestFile = manifestMap[target];
  if (!manifestFile) {
    throw new Error(`Unsupported Chromium target "${target}". Use "chrome" or "edge".`);
  }

  const outDir = path.join(root, target);
  rmrf(outDir);
  fs.mkdirSync(outDir, { recursive: true });
  for (const dir of ["dist", "css", "images", "_locales", "view"]) {
    copyDir(path.join(root, dir), path.join(outDir, dir));
  }

  // Exclude test-only files from production extension packages
  rmrf(path.join(outDir, "view", "test.html"));
  rmrf(path.join(outDir, "css", "mocha.css"));
  for (const file of fs.readdirSync(path.join(outDir, "dist"))) {
    if (file.endsWith(".map")) {
      rmrf(path.join(outDir, "dist", file));
    }
  }

  fs.copyFileSync(path.join(root, "LICENSE"), path.join(outDir, "LICENSE"));
  if (fs.existsSync(path.join(root, "NOTICE"))) {
    fs.copyFileSync(path.join(root, "NOTICE"), path.join(outDir, "NOTICE"));
  }
  fs.copyFileSync(path.join(root, "manifests", manifestFile), path.join(outDir, "manifest.json"));
  fs.copyFileSync(path.join(root, "manifests", "schema-chrome.json"), path.join(outDir, "schema.json"));
  fs.copyFileSync(path.join(root, "manifests", "manifest-pwa.json"), path.join(outDir, "manifest-pwa.json"));
  console.log(`Built myAuth ${target} extension into ./${target}`);
}

function createReleaseZip(target, outDir) {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8")
  );
  const version = pkg.version || "1.0.0";
  const releaseDir = path.join(root, "release");
  fs.mkdirSync(releaseDir, { recursive: true });
  const zipPath = path.join(releaseDir, `myAuth-${target}-v${version}.zip`);
  rmrf(zipPath);

  if (process.platform === "win32") {
    const escapedSrc = outDir.replace(/'/g, "''");
    const escapedDest = zipPath.replace(/'/g, "''");
    const psScript = [
      "Add-Type -AssemblyName System.IO.Compression",
      "Add-Type -AssemblyName System.IO.Compression.FileSystem",
      `$src = (Resolve-Path '${escapedSrc}').Path`,
      `$dest = '${escapedDest}'`,
      "if (Test-Path $dest) { Remove-Item $dest -Force }",
      "$zip = [System.IO.Compression.ZipFile]::Open($dest, [System.IO.Compression.ZipArchiveMode]::Create)",
      "try {",
      "  Get-ChildItem -Path $src -Recurse -File | ForEach-Object {",
      "    $rel = $_.FullName.Substring($src.Length).TrimStart('\\', '/') -replace '\\\\', '/'",
      "    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null",
      "  }",
      "} finally { $zip.Dispose() }",
    ].join("; ");
    const encoded = Buffer.from(psScript, "utf16le").toString("base64");
    execSync(`powershell -NoProfile -EncodedCommand ${encoded}`, {
      cwd: root,
      stdio: "inherit",
    });
  } else {
    execSync(`zip -r -q "${zipPath}" .`, { cwd: outDir, stdio: "inherit" });
  }
  console.log(`Packaged release archive: ./release/myAuth-${target}-v${version}.zip`);
}

function buildExtension(targetArg = "chrome", options = {}) {
  const targets =
    targetArg === "chromium" || targetArg === "all"
      ? ["chrome", "edge"]
      : [targetArg];

  rmrf(path.join(root, "build"));
  rmrf(path.join(root, "dist"));
  rmrf(path.join(root, "css"));
  rmrf(path.join(root, "test"));

  console.log(`Compiling myAuth extension production bundle (${targets.join(", ")})...`);
  run("npx webpack --config webpack.prod.js");
  run("npx sass --no-source-map sass:css");
  fs.copyFileSync(path.join(root, "sass", "DroidSansMono.woff2"), path.join(root, "css", "DroidSansMono.woff2"));

  try {
    run("npx npm-license-generator --out-path ./view/licenses.html --template ./scripts/licenses-template.html");
  } catch (err) {
    console.warn("License generation fallback:", err.message);
    fs.copyFileSync(path.join(root, "scripts", "licenses-template.html"), path.join(root, "view", "licenses.html"));
  }

  for (const t of targets) {
    packageTarget(t);
    if (options.zip) {
      createReleaseZip(t, path.join(root, t));
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const zip = args.includes("--zip");
  const target = (args.find((a) => !a.startsWith("-")) || "chrome").toLowerCase();
  buildExtension(target, { zip });
}

module.exports = { buildExtension };

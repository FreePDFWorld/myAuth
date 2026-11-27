const { buildExtension } = require("./build-extension");

buildExtension(process.argv[2] || "chrome");

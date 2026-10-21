const path = require("path");

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: [],
    // data/*.json sits above this project and is opened through paths built at
    // runtime, which the file tracer cannot follow. Widen the trace root and
    // name the files so the deployed function ships with them; without this the
    // serverless bundle omits them and every load falls back to DATA_CDN_BASE.
    outputFileTracingRoot: path.join(__dirname, ".."),
    outputFileTracingIncludes: {
      "/api/analyze": ["../data/*.json"],
    },
  },
};

module.exports = nextConfig;

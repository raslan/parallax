import { defineDocs, defineConfig } from "fumadocs-mdx/config";

export const docs = defineDocs({
  dir: "content/docs",
});

export default defineConfig({
  mdxOptions: {
    rehypeCodeOptions: {
      themes: { light: "github-light", dark: "github-dark" },
      // github-dark's comment grey is under 4.5:1 on the code background.
      colorReplacements: { "github-dark": { "#6a737d": "#8b949e" } },
    },
  },
});

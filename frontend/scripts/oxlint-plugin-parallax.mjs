const BACKEND_PATH = /(^|[\s'"`/.])backend\//;

export default {
  meta: { name: "parallax" },
  rules: {
    "no-backend-paths": {
      create: (context) => ({
        Literal(node) {
          if (typeof node.value === "string" && BACKEND_PATH.test(node.value)) {
            context.report({
              node,
              message:
                "The frontend never reads the backend's files; fetch what it needs from the API.",
            });
          }
        },
      }),
    },
  },
};

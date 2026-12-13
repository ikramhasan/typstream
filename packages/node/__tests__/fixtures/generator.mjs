// A file generator for the plugin tests: `/generated.typ` says how long the source it was given is, and a second
// generator fails when the source asks it to.
export default [
  {
    name: "length",
    open: () => ({
      files: async (source) => ({ "generated.typ": `#let generated = "made from ${source.length} characters"\n` }),
    }),
  },
  {
    name: "failing",
    open: () => ({
      files: (source) => {
        if (source.includes("FAIL")) throw new Error("asked to fail");
        return {};
      },
    }),
  },
];

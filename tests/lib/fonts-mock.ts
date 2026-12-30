/** Next.js turns font calls into CSS during the build; tests have no such step. */
export default (options: { variable: string }) => ({ variable: options.variable, className: "" });

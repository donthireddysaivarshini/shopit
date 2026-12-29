/** Next.js turns font calls into CSS during the build; tests have no such step. */
const font = (options: { variable: string }) => ({ variable: options.variable, className: "" });
const names = ["Cormorant_Garamond", "DM_Sans", "Inter", "Jost", "Karla", "Lato", "Libre_Baskerville", "Lora", "Marcellus", "Montserrat", "Nunito_Sans", "Playfair_Display", "Poppins", "Work_Sans"];
export default Object.fromEntries(names.map((name) => [name, font]));

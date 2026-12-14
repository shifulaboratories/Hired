// pdfjs ships no types for its worker entry. pdf-text.ts only hands the module
// to pdfjs itself, so "some module" is all the compiler needs to know.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs";

/**
 * Every catalog, one per area of the app. Adding an area is a file beside
 * these and a line in AREAS; tools/rules.test.mjs reads this directory, so a
 * file left out of AREAS shows up there as a set of unused keys.
 */
import application from "./application";
import apply from "./apply";
import board from "./board";
import common from "./common";
import frame from "./frame";
import letters from "./letters";
import me from "./me";
import resumes from "./resumes";
import today from "./today";

const AREAS = [frame, common, today, board, application, me, resumes, letters, apply] as const;

type Area = (typeof AREAS)[number];
type Union<T> = T extends unknown ? T : never;
type KeysOf<A> = A extends { en: infer E } ? keyof E : never;

export type MessageKey = Union<KeysOf<Area>> & string;
export type Messages = Record<MessageKey, string>;

function merge(lang: "en" | "es" | "fr" | "de"): Messages {
  return Object.assign({}, ...AREAS.map((area) => area[lang])) as Messages;
}

export const en = merge("en");
export const es = merge("es");
export const fr = merge("fr");
export const de = merge("de");

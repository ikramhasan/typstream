// Images on their way to the app's storage (`TypstEditorOptions.uploadImage`). An image goes into the
// document at once, read from the file the teacher picked, pasted or dropped, under a temporary
// path; a veil over it on the pages says it is uploading. Once the app's upload gives its URL, the
// source names the URL instead, in the text and in the undo history alike (`EditorView.rewrite`),
// so no undo brings the temporary path back; a failed upload takes the image out again and says so.

import { type EditorView, typstString } from "@typstream/editor-core";
import { type CSSProperties, useEffect, useReducer } from "react";
import type { TypstEditorController } from "./editor";
import { useEditorFrame } from "./hooks";
import { paneOf, unionOf } from "./place";

/** An image uploading: the temporary path the source names it by until its URL comes. @beta */
export interface Upload {
  /** A key for the upload, unique in the editor. */
  id: number;
  /** The temporary path the source names the image by until its URL comes. */
  path: string;
  /** The file's own name, for the teacher. */
  name: string;
}

/** Image types Typst reads, as files say them. */
const IMAGE_TYPE = /^image\/(?:png|jpeg|gif|svg\+xml|webp)$/;

/**
 * The image files a paste or a drop carries: its files, or its items' (some browsers list a picture
 * copied from a page only there).
 * @beta
 */
export const imageFiles = (data: DataTransfer | null | undefined): File[] => {
  if (!data) return [];
  const files = data.files.length
    ? [...data.files]
    : [...data.items].flatMap((i) => (i.kind === "file" ? [i.getAsFile()].filter((f): f is File => !!f) : []));
  return files.filter((f) => IMAGE_TYPE.test(f.type));
};

/** The call the editor writes for an image at `path`. @beta */
export const imageCall = (path: string): string => `#image(${typstString(path)})`;

/**
 * The key the document's files have a URL's file by, as Typst reads `#image("https://…")`: a path
 * from the root, empty segments gone (`/https:/host/a.png`), as `resolveImage`'s images are written.
 * @beta
 */
export const fileKeyOf = (path: string): string =>
  `/${path
    .split("/")
    .filter((s) => s !== "" && s !== ".")
    .join("/")}`;

/** Every place `path` is named as a string, by `url` now. @beta */
export const withUrl = (text: string, path: string, url: string): string =>
  text.split(typstString(path)).join(typstString(url));

/**
 * `text` without the image calls for `path`: an image on a line of its own goes with its line, and
 * with the blank line it made with the one before.
 * @beta
 */
export const withoutImage = (text: string, path: string): string => {
  const call = imageCall(path);
  let out = text;
  for (let i = out.indexOf(call); i >= 0; i = out.indexOf(call, i)) {
    const start = out.lastIndexOf("\n", i - 1) + 1;
    const eol = out.indexOf("\n", i + call.length);
    const end = eol < 0 ? out.length : eol;
    if (out.slice(start, end).trim() === call) {
      let from = start;
      let to = eol < 0 ? end : eol + 1;
      if (from >= 2 && out.slice(from - 2, from) === "\n\n" && (to >= out.length || out[to] === "\n")) from--;
      else if (from === 0 && out[to] === "\n") to++;
      out = out.slice(0, from) + out.slice(to);
      i = from;
    } else {
      out = out.slice(0, i) + out.slice(i + call.length);
    }
  }
  return out;
};

/** The smallest veil, px: room for its spinner. */
const MIN_VEIL = 28;

/** Where an upload's image is on the pages: the box around its call's, in client coordinates. */
const boxOf = (view: EditorView, path: string) => {
  const call = imageCall(path);
  const text = view.state.text;
  const boxes: DOMRect[] = [];
  for (let i = text.indexOf(call); i >= 0; i = text.indexOf(call, i + call.length))
    boxes.push(...view.boxesOf(i, i + call.length));
  return unionOf(boxes);
};

/** A veil over an image uploading. @beta */
export interface UploadVeil {
  /** The upload's id, a key for the veil. */
  id: number;
  /** Where it goes: over the image, inside the pane (fixed). */
  style: CSSProperties;
  /** Too small for its words (an icon): a spinner alone. */
  small: boolean;
}

/** What {@link useUploads} returns. @beta */
export interface UploadsState {
  /** A veil over each image uploading that is in view, with a spinner and "Uploading…". */
  readonly veils: readonly UploadVeil[];
  /** What the uploads say to a screen reader (`aria-live`): how many are on their way, or the last one's end. */
  readonly status: string;
  /** A failed upload's message, `null` for none. */
  readonly error: string | null;
  /** Where the message goes: centred at the foot of the pages' pane (fixed). */
  readonly errorStyle: CSSProperties;
  /** Dismisses the message, the keys back in the document. */
  dismiss(): void;
}

/**
 * The images on their way to `uploadImage`, placed over the pages: a veil over each, inside the part
 * of the window that shows the pages, following the view and the scroll; a status for a screen reader;
 * a failure's message where the teacher is looking (the foot of the pane) until dismissed.
 * @beta
 */
export const useUploads = (editor: TypstEditorController): UploadsState => {
  const { view, uploads } = editor;
  useEditorFrame(view);
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (uploads.length === 0 && !editor.uploadError) return;
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
    };
  }, [uploads.length, editor.uploadError]);
  const pane = view && (uploads.length > 0 || editor.uploadError) ? paneOf(view) : null;
  const veils: UploadVeil[] = [];
  if (view && pane)
    for (const u of uploads) {
      const box = boxOf(view, u.path);
      if (!box) continue;
      // A small image (an icon) still gets a spinner the size of one, around its middle.
      const grow = (a: number, b: number) => Math.max(0, MIN_VEIL - (b - a)) / 2;
      const dx = grow(box.left, box.right);
      const dy = grow(box.top, box.bottom);
      const left = Math.max(box.left - dx, pane.left);
      const top = Math.max(box.top - dy, pane.top);
      const right = Math.min(box.right + dx, pane.right);
      const bottom = Math.min(box.bottom + dy, pane.bottom);
      // Scrolled out of the pane.
      if (right - left < 4 || bottom - top < 4) continue;
      veils.push({
        id: u.id,
        style: { position: "fixed", left, top, width: right - left, height: bottom - top },
        small: right - left < 120 || bottom - top < 40,
      });
    }
  return {
    veils,
    status: uploads.length
      ? `Uploading ${uploads.length === 1 ? (uploads[0] as Upload).name : `${uploads.length} images`}…`
      : editor.uploadStatus,
    error: editor.uploadError,
    errorStyle: pane
      ? { position: "fixed", left: (pane.left + pane.right) / 2, top: Math.max(pane.top, pane.bottom - 64) }
      : {},
    dismiss: editor.dismissUploadError,
  };
};

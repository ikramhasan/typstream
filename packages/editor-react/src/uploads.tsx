// Images on their way to the app's storage (`TypstEditorProps.uploadImage`). An image goes into the
// document at once, read from the file the teacher picked, pasted or dropped, under a temporary
// path; a veil over it on the pages says it is uploading. Once the app's upload gives its URL, the
// source names the URL instead, in the text and in the undo history alike (`EditorView.rewrite`),
// so no undo brings the temporary path back; a failed upload takes the image out again and says so.

import { type EditorView, typstString } from "@typstream/editor-core";
import { useEffect, useReducer } from "react";
import { paneOf, unionOf } from "./place";

/** An image uploading: the temporary path the source names it by until its URL comes. */
export interface Upload {
  id: number;
  path: string;
  /** The file's own name, for the teacher. */
  name: string;
}

/** Image types Typst reads, as files say them. */
const IMAGE_TYPE = /^image\/(?:png|jpeg|gif|svg\+xml|webp)$/;

/**
 * The image files a paste or a drop carries: its files, or its items' (some browsers list a picture
 * copied from a page only there).
 */
export const imageFiles = (data: DataTransfer | null | undefined): File[] => {
  if (!data) return [];
  const files = data.files.length
    ? [...data.files]
    : [...data.items].flatMap((i) => (i.kind === "file" ? [i.getAsFile()].filter((f): f is File => !!f) : []));
  return files.filter((f) => IMAGE_TYPE.test(f.type));
};

/** The call the editor writes for an image at `path`. */
export const imageCall = (path: string): string => `#image(${typstString(path)})`;

/**
 * The key the document's files have a URL's file by, as Typst reads `#image("https://…")`: a path
 * from the root, empty segments gone (`/https:/host/a.png`), as `resolveImage`'s images are written.
 */
export const fileKeyOf = (path: string): string =>
  `/${path
    .split("/")
    .filter((s) => s !== "" && s !== ".")
    .join("/")}`;

/** Every place `path` is named as a string, by `url` now. */
export const withUrl = (text: string, path: string, url: string): string =>
  text.split(typstString(path)).join(typstString(url));

/**
 * `text` without the image calls for `path`: an image on a line of its own goes with its line, and
 * with the blank line it made with the one before.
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

/**
 * A veil over each image uploading, with a spinner and "Uploading…", inside the part of the window
 * that shows the pages. Re-rendered with the view (the chrome follows its frames) and on scroll.
 */
export const UploadVeils = ({ view, uploads }: { view: EditorView; uploads: readonly Upload[] }) => {
  const [, again] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (uploads.length === 0) return;
    window.addEventListener("scroll", again, true);
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", again, true);
      window.removeEventListener("resize", again);
    };
  }, [uploads.length]);
  if (uploads.length === 0) return null;
  const pane = paneOf(view);
  return (
    <>
      {uploads.map((u) => {
        const box = boxOf(view, u.path);
        if (!box) return null;
        // A small image (an icon) still gets a spinner the size of one, around its middle.
        const grow = (a: number, b: number) => Math.max(0, MIN_VEIL - (b - a)) / 2;
        const dx = grow(box.left, box.right);
        const dy = grow(box.top, box.bottom);
        const left = Math.max(box.left - dx, pane.left);
        const top = Math.max(box.top - dy, pane.top);
        const right = Math.min(box.right + dx, pane.right);
        const bottom = Math.min(box.bottom + dy, pane.bottom);
        // Scrolled out of the pane.
        if (right - left < 4 || bottom - top < 4) return null;
        return (
          <div
            key={u.id}
            className="tse-uploading"
            data-small={right - left < 120 || bottom - top < 40 ? "" : undefined}
            style={{ left, top, width: right - left, height: bottom - top }}
            aria-hidden="true"
          >
            <span>
              <i className="tse-spinner" />
              <b>Uploading…</b>
            </span>
          </div>
        );
      })}
    </>
  );
};

/** What the uploads say to a screen reader: how many are on their way, and the last one's end. */
export const UploadStatus = ({ uploads, said }: { uploads: readonly Upload[]; said: string }) => (
  <p className="tse-sr" aria-live="polite">
    {uploads.length
      ? `Uploading ${uploads.length === 1 ? (uploads[0] as Upload).name : `${uploads.length} images`}…`
      : said}
  </p>
);

/** A failed upload, said where the teacher is looking (the foot of the pages' pane) until dismissed. */
export const UploadError = ({ view, message, onClose }: { view: EditorView; message: string; onClose: () => void }) => {
  const pane = paneOf(view);
  return (
    <div
      className="tse-toast"
      role="alert"
      style={{ left: (pane.left + pane.right) / 2, top: Math.max(pane.top, pane.bottom - 64) }}
    >
      <span>{message}</span>
      <button type="button" onClick={onClose}>
        Dismiss
      </button>
    </div>
  );
};

// Following an editor view from React.

import type { EditorView } from "@typstream/editor-core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Re-renders after the view changes (state, layout, focus), at most once a frame: a key changes the
 * state and then the layout, and the toolbars only need the last of them. React renders the update
 * after the frame, so typing never waits for the chrome. Returns a number that changes each time.
 * @beta
 */
export const useEditorFrame = (view: EditorView | null): number => {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!view) return;
    let frame = 0;
    const off = view.subscribe(() => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        setVersion((v) => v + 1);
      });
    });
    return () => {
      off();
      cancelAnimationFrame(frame);
    };
  }, [view]);
  return version;
};

/**
 * What `measure` says now: measured again after every render (the editor's state or layout
 * changed), on scroll and on resize, and kept while it says the same. `undefined` keeps the last
 * value: the thing is there but has no box yet (an equation emptied to be typed again).
 * @beta
 */
export const usePlacement = <T>(measure: () => T | null | undefined): T | null => {
  const [value, setValue] = useState<T | null>(null);
  const latest = useRef(measure);
  latest.current = measure;
  const last = useRef("null");
  const place = useCallback(() => {
    const next = latest.current();
    if (next === undefined) return;
    const key = JSON.stringify(next);
    if (key === last.current) return;
    last.current = key;
    setValue(next);
  }, []);
  useLayoutEffect(place);
  useEffect(() => {
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [place]);
  return value;
};

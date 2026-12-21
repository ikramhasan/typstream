"use client";

// Images: the toolbar's image menu (a file from the computer, or an image's address; `large`: a ribbon's
// Picture button), and what shows
// while one uploads to the app's storage (`uploadImage`): a veil over it on the pages, a status a
// screen reader reads, and a message where the teacher is looking if it fails.

import { useEditorRef, useUploads } from "@typstream/editor-react";
import { useRef, useState } from "react";
import {
  Caret,
  EditorLayer,
  EditorPopoverContent,
  Hint,
  ToolButton,
  usePopup,
} from "@/components/typst-editor/editor-ui";
import { EditorIcon } from "@/components/typst-editor/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverTrigger } from "@/components/ui/popover";

/** Image types Typst reads. */
const IMAGE_TYPES = "image/png,image/jpeg,image/gif,image/svg+xml,image/webp";

/** The image menu: shown where the editor can insert an image (`uploadImage`, `onFilesChange` or `resolveImage`). */
export function ImageMenu({ large }: { large?: boolean }) {
  const editor = useEditorRef();
  const { open, setOpen, finalFocus } = usePopup();
  const [asking, setAsking] = useState(false);
  const [url, setUrl] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { uploadImage, imageByUrl, view } = editor;
  if (!uploadImage && !imageByUrl) return null;
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) {
            setAsking(false);
            setUrl("");
          }
          setOpen(next);
        }}
      >
        <Hint label="Insert image">
          <PopoverTrigger
            render={
              <ToolButton label="Insert image" name="Insert image" icon="image" large={large} aria-haspopup="menu">
                {large ? (
                  <>
                    Picture
                    <Caret />
                  </>
                ) : undefined}
              </ToolButton>
            }
          />
        </Hint>
        <EditorPopoverContent
          finalFocus={finalFocus}
          aria-label="Image"
          role={asking ? "dialog" : undefined}
          className={asking ? "w-72" : "w-56 p-1"}
        >
          {asking && imageByUrl ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!url.trim()) return;
                setOpen(false);
                imageByUrl(url.trim());
              }}
            >
              <Label htmlFor="typst-editor-image-url">Image address</Label>
              <Input
                id="typst-editor-image-url"
                value={url}
                placeholder="https://…/picture.png"
                autoFocus
                onChange={(e) => setUrl(e.target.value)}
              />
              <Button type="submit" size="sm" className="self-start">
                Insert image
              </Button>
            </form>
          ) : (
            <div role="menu" aria-label="Insert image">
              {uploadImage && (
                <MenuButton
                  icon="upload"
                  onClick={() => {
                    setOpen(false);
                    input.current?.click();
                  }}
                >
                  Upload from computer
                </MenuButton>
              )}
              {imageByUrl && (
                <MenuButton icon="link" onClick={() => setAsking(true)}>
                  By URL
                </MenuButton>
              )}
            </div>
          )}
        </EditorPopoverContent>
      </Popover>
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) uploadImage?.(file);
          else view?.focus();
        }}
      />
    </>
  );
}

function MenuButton({ icon, onClick, children }: { icon: string; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      role="menuitem"
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent [&_svg]:size-4"
      onClick={onClick}
    >
      <EditorIcon name={icon} />
      {children}
    </button>
  );
}

/** The images uploading: a veil over each on the pages, their status, and a failed upload's message. */
export function UploadVeils() {
  const u = useUploads();
  return (
    <EditorLayer>
      {u.veils.map((v) => (
        <div
          key={v.id}
          data-slot="upload-veil"
          data-small={v.small ? "" : undefined}
          className="pointer-events-none z-[2] flex animate-in items-center justify-center rounded-xs bg-white/55 outline-2 -outline-offset-2 outline-primary fade-in-0 motion-reduce:animate-none"
          style={v.style}
          aria-hidden="true"
        >
          <span className="inline-flex items-center gap-1.5 rounded-full bg-popover px-2.5 py-1 text-xs whitespace-nowrap shadow-sm">
            <span className="size-3.5 animate-spin rounded-full border-2 border-primary/25 border-t-primary motion-reduce:[animation-duration:2.4s]" />
            {!v.small && <b className="font-medium">Uploading…</b>}
          </span>
        </div>
      ))}
      <p data-slot="upload-status" className="sr-only" aria-live="polite">
        {u.status}
      </p>
      {u.error && (
        <div
          className="z-[4] flex max-w-[min(480px,calc(100vw-32px))] -translate-x-1/2 animate-in items-center gap-3 rounded-lg bg-foreground py-2 pr-2 pl-3.5 text-background shadow-lg fade-in-0 motion-reduce:animate-none"
          role="alert"
          style={u.errorStyle}
        >
          <span>{u.error}</span>
          <Button size="sm" variant="ghost" className="hover:bg-background/20" onClick={u.dismiss}>
            Dismiss
          </Button>
        </div>
      )}
    </EditorLayer>
  );
}

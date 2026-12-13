"use client";
// The worksheet on the page: typstream's <Typstream>, given the server's static HTML, which it shows until the
// engine has drawn the document (and which is all a crawler without JavaScript gets).
import { Typstream } from "typstream";
import { PAGE_PLUGINS } from "./plugins";

export function WorksheetView({ source, staticHtml }: { source: string; staticHtml?: string }) {
  return (
    <Typstream source={source} staticHtml={staticHtml} plugins={PAGE_PLUGINS} target="paged" className="worksheet" />
  );
}

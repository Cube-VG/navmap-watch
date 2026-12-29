// The iPhone shortcut behind "Share, then NavMap", as an unsigned file: node tools/make-shortcut.mjs NavMap.shortcut
// iOS only adds signed ones: `shortcuts sign --mode anyone` on a Mac that is signed in to iCloud, or a signing service.
// The signed file, docs/NavMap.shortcut, came from sign.shortcuty.app and was unpacked and compared with this one. After
// a change here, sign it again. iOS names the shortcut after the file. No one's code is in it: iOS asks
// for it when the shortcut is added.

import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const CODE = "6B0E7C1A-52F4-4C0B-9C55-0B8D3F1E7A01";
const ANSWER = "6B0E7C1A-52F4-4C0B-9C55-0B8D3F1E7A02";

const plain = (string) => ({ Value: { string }, WFSerializationType: "WFTextTokenString" });
const filled = (from) => ({ Value: { string: "￼", attachmentsByRange: { "{0, 1}": from } }, WFSerializationType: "WFTextTokenString" });
const output = (OutputUUID, OutputName) => ({ Type: "ActionOutput", OutputUUID, OutputName });
const action = (name, WFWorkflowActionParameters) => ({ WFWorkflowActionIdentifier: `is.workflow.actions.${name}`, WFWorkflowActionParameters });
const field = (key, value) => ({ WFItemType: 0, WFKey: plain(key), WFValue: value });

export const shortcut = {
  WFWorkflowActions: [
    action("gettext", { UUID: CODE, WFTextActionText: "" }),
    action("downloadurl", {
      UUID: ANSWER,
      WFURL: "https://navmap.download/iphone/go",
      WFHTTPMethod: "POST",
      WFHTTPBodyType: "JSON",
      WFJSONValues: {
        Value: { WFDictionaryFieldValueItems: [field("p", filled(output(CODE, "Text"))), field("u", filled({ Type: "ExtensionInput" }))] },
        WFSerializationType: "WFDictionaryFieldValue",
      },
    }),
    action("notification", { WFNotificationActionTitle: "NavMap", WFNotificationActionBody: filled(output(ANSWER, "Contents of URL")) }),
  ],
  WFWorkflowImportQuestions: [
    { ActionIndex: 0, Category: "Parameter", ParameterKey: "WFTextActionText", DefaultValue: "", Text: "Paste your code from navmap.download/iphone" },
  ],
  WFWorkflowTypes: ["ActionExtension"],
  WFWorkflowInputContentItemClasses: ["WFURLContentItem", "WFStringContentItem", "WFRichTextContentItem", "WFLocationContentItem", "WFMKMapItemContentItem"],
  WFWorkflowOutputContentItemClasses: [],
  WFWorkflowHasShortcutInputVariables: true,
  // Tapped by itself rather than from Share: the link that was copied last.
  WFWorkflowNoInputBehavior: { Name: "WFWorkflowNoInputBehaviorGetClipboard", Parameters: {} },
  WFWorkflowIcon: { WFWorkflowIconStartColor: 463140863, WFWorkflowIconGlyphNumber: 59768 },
  WFWorkflowClientVersion: "2605.0.5",
  WFWorkflowMinimumClientVersion: 900,
  WFWorkflowMinimumClientVersionString: "900",
};

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function xml(v) {
  if (typeof v === "boolean") return `<${v}/>`;
  if (typeof v === "number") return `<integer>${v}</integer>`;
  if (typeof v === "string") return `<string>${escape(v)}</string>`;
  if (Array.isArray(v)) return `<array>${v.map(xml).join("")}</array>`;
  return `<dict>${Object.entries(v).map(([k, x]) => `<key>${escape(k)}</key>${xml(x)}`).join("")}</dict>`;
}
export const file = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">${xml(shortcut)}</plist>
`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) writeFileSync(process.argv[2] ?? "NavMap.shortcut", file());

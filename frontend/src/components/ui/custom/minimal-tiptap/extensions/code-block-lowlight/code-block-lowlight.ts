import { CodeBlockLowlight as TiptapCodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { common, createLowlight } from "lowlight";
import type { CodeBlockLowlightOptions } from "@tiptap/extension-code-block-lowlight";

export const CodeBlockLowlight = TiptapCodeBlockLowlight.extend({
  addOptions(): CodeBlockLowlightOptions {
    const parentOptions = this.parent?.() ?? {};

    return {
      ...parentOptions,
      lowlight: createLowlight(common),
      defaultLanguage: null,
      languageClassPrefix: "language-",
      HTMLAttributes: {
        class: "block-node",
      },
      exitOnTripleEnter: true,
      exitOnArrowDown: true,
      exitOnArrowUp: true,
      enableTabIndentation: true,
      tabSize: 2,
    };
  },
});

export default CodeBlockLowlight;

---
agent: 'agent'
description: 'This prompt is used to generate a production-ready slide deck generator in Node.js using TypeScript and PptxGenJS. The generator reads a JSON file and creates an editable PowerPoint .pptx file with various slide templates and features.'
model: 'GPT-5.3-Codex'
---

You are building a production-ready slide deck generator.

Goal:
Create a Node.js project that reads a docs/slides/team_context_engine_deck.json file and generates an editable PowerPoint .pptx file using PptxGenJS.

Requirements:
1. Use TypeScript.
2. Use PptxGenJS.
3. Input file: docs/slides/team_context_engine_deck.json
4. Output file: docs/slides/output/deck.pptx
5. Use 16:9 widescreen layout.
6. Implement reusable slide templates:
   - title
   - section
   - bullets
   - two_column
   - comparison
   - chart
   - quote
   - closing
7. Support speaker notes.
8. Support theme settings from deck.json:
   - font
   - primaryColor
   - accentColor
   - backgroundColor
9. Add automatic slide numbers except on the title slide.
10. Add README.md with setup and run instructions.
11. Add npm scripts:
   - npm run build
   - npm run generate
12. Add validation for deck.json and clear error messages.
13. Keep the design clean, modern, and suitable for a business/technical presentation.

Create all necessary files:
- package.json
- tsconfig.json
- src/index.ts
- src/templates.ts
- src/types.ts
- src/validate.ts
- docs/slides/team_context_engine_deck.json example
- README.md

After implementation, explain how to run it.

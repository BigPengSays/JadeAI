#!/usr/bin/env node
/**
 * JadeAI CLI — render resumes to all templates without Docker / Next server.
 *
 * Usage:
 *   pnpm jadeai export <input> -o ./out --format pdf,docx
 *   pnpm jadeai templates
 *   pnpm jadeai parse <input> -o resume.json
 *
 * Input: .txt .md .docx .doc .pdf .html .json (JadeAI export or parsed JSON)
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, extname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { TEMPLATES } from '@/lib/constants';
import { extractTextFromFile } from './extract-text';
import { heuristicParseResume } from './heuristic-parse';
import { parsedToResume, loadJadeJson } from './build-resume';
import { renderAllTemplates, type RenderFormat } from './render';
import type { ParsedResume } from '@/lib/ai/parse-schema';
import type { ResumeWithSections } from '@/app/api/resume/[id]/export/utils';

// Ensure export imports that touch DB get a writable sqlite path (side-effect only).
process.env.JADE_RUNTIME ||= 'desktop';
process.env.AUTH_ENABLED ||= 'false';
process.env.SQLITE_PATH ||= resolve(tmpdir(), 'jadeai-cli.db');

function printHelp() {
  console.log(`JadeAI CLI — offline multi-template resume export

Commands:
  export <file>     Parse input and export all (or selected) templates
  parse <file>      Parse input to JadeAI JSON (no render)
  templates         List template ids

Options:
  -o, --out <dir>          Output directory (default: ./jadeai-out)
  -f, --format <list>      pdf,docx,html,json (default: pdf,docx)
  -t, --template <list>    Comma-separated template ids (default: all)
  --title <name>           Resume title
  --basename <name>        Output filename prefix
  --fit-one-page           PDF fit-to-one-page mode
  --ai                     Use AI parser (needs AI_API_KEY / AI_BASE_URL / AI_MODEL)
  -h, --help               Show help

Examples:
  pnpm jadeai export ./resume.docx -o ./out
  pnpm jadeai export ./resume.pdf --format pdf -t classic,modern,ats
  pnpm jadeai parse ./resume.txt -o ./parsed.json
`);
}

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const opts: {
    cmd: string;
    file?: string;
    out: string;
    formats: RenderFormat[];
    templates?: string[];
    title?: string;
    basename?: string;
    fitOnePage: boolean;
    ai: boolean;
  } = {
    cmd: args[0] || 'help',
    out: './jadeai-out',
    formats: ['pdf', 'docx'],
    fitOnePage: false,
    ai: false,
  };

  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    const next = () => args[++i];
    if (a === '-h' || a === '--help') opts.cmd = 'help';
    else if (a === '-o' || a === '--out') opts.out = next();
    else if (a === '-f' || a === '--format') {
      opts.formats = next()
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean) as RenderFormat[];
    } else if (a === '-t' || a === '--template') {
      opts.templates = next()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (a === '--title') opts.title = next();
    else if (a === '--basename') opts.basename = next();
    else if (a === '--fit-one-page') opts.fitOnePage = true;
    else if (a === '--ai') opts.ai = true;
    else if (!a.startsWith('-') && !opts.file) opts.file = a;
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

async function loadResumeFromFile(
  filePath: string,
  opts: { title?: string; ai?: boolean }
): Promise<{ resume: ResumeWithSections; parsed?: ParsedResume }> {
  const abs = resolve(filePath);
  const ext = extname(abs).toLowerCase();

  if (ext === '.json') {
    const data = JSON.parse(readFileSync(abs, 'utf8'));
    const jade = loadJadeJson(data);
    if (jade) return { resume: jade };
    // Treat as ParsedResume-like
    if (data.personalInfo || data.personal_info) {
      const parsed = heuristicNormalizeParsed(data);
      return {
        resume: parsedToResume(parsed, { title: opts.title }),
        parsed,
      };
    }
    throw new Error('JSON is neither JadeAI export nor parsed resume schema');
  }

  const text = await extractTextFromFile(abs);
  let parsed: ParsedResume;

  if (opts.ai) {
    parsed = await aiParseText(text);
  } else {
    parsed = heuristicParseResume(text);
    if (!parsed.personalInfo?.fullName && text.length > 50) {
      console.warn(
        '[jadeai] Heuristic parse found no name. Re-run with --ai if you have an API key, or pass a cleaner .txt.'
      );
    }
  }

  const resume = parsedToResume(parsed, {
    title: opts.title || `${parsed.personalInfo?.fullName || basename(abs, ext)}的简历`,
  });
  return { resume, parsed };
}

function heuristicNormalizeParsed(data: Record<string, unknown>): ParsedResume {
  // Minimal adapter if user passes parse-schema shaped JSON
  return data as unknown as ParsedResume;
}

async function aiParseText(text: string): Promise<ParsedResume> {
  const apiKey = process.env.AI_API_KEY || process.env.OPENAI_API_KEY;
  const baseURL = process.env.AI_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
  const model = process.env.AI_MODEL || 'gpt-4o-mini';
  if (!apiKey) {
    throw new Error('--ai requires AI_API_KEY (or OPENAI_API_KEY) in the environment');
  }

  const { generateText } = await import('ai');
  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI({ apiKey, baseURL });

  const system = `You are a resume parser. Return ONLY compact JSON with keys:
personalInfo{fullName,jobTitle,age,gender,email,phone,location,educationLevel,yearsOfExperience,wechat,website,linkedin,github},
summary, workExperience[{company,position,location,startDate,endDate,current,description,highlights[]}],
education[{institution,degree,field,location,startDate,endDate,gpa,highlights[]}],
skills[{name,skills[]}], projects[{name,description,technologies[],highlights[]}],
certifications[{name,issuer,date}], languages[{language,proficiency}].
Dates YYYY-MM. current jobs: current=true, endDate=null. No markdown.`;

  const result = await generateText({
    model: openai(model),
    system,
    prompt: `Extract resume JSON from:\n\n${text.slice(0, 60000)}`,
  });

  let raw = result.text.trim();
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) raw = fence[1].trim();
  const parsed = JSON.parse(raw) as ParsedResume;
  if (!parsed.personalInfo) throw new Error('AI parse returned no personalInfo');
  return parsed;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv);
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }

  if (opts.cmd === 'help' || opts.cmd === '-h' || opts.cmd === '--help') {
    printHelp();
    return;
  }

  if (opts.cmd === 'templates') {
    console.log(`Templates (${TEMPLATES.length}):`);
    for (const t of TEMPLATES) console.log(`  ${t}`);
    return;
  }

  if (opts.cmd === 'parse') {
    if (!opts.file) {
      console.error('Usage: jadeai parse <file> [-o out.json]');
      process.exit(1);
    }
    const { resume, parsed } = await loadResumeFromFile(opts.file, {
      title: opts.title,
      ai: opts.ai,
    });
    const outPath = resolve(opts.out.endsWith('.json') ? opts.out : resolve(opts.out, 'resume.json'));
    mkdirSync(resolve(outPath, '..'), { recursive: true });
    writeFileSync(outPath, JSON.stringify(parsed || resume, null, 2), 'utf8');
    console.log(`Wrote ${outPath}`);
    console.log(`Name: ${resume.title}`);
    return;
  }

  if (opts.cmd === 'export') {
    if (!opts.file) {
      console.error('Usage: jadeai export <file> -o ./out --format pdf,docx');
      process.exit(1);
    }
    if (opts.templates) {
      const unknown = opts.templates.filter((t) => !(TEMPLATES as readonly string[]).includes(t));
      if (unknown.length) {
        console.error(`Unknown templates: ${unknown.join(', ')}`);
        process.exit(1);
      }
    }

    console.log(`Loading ${opts.file} ...`);
    const { resume } = await loadResumeFromFile(opts.file, {
      title: opts.title,
      ai: opts.ai,
    });
    console.log(`Resume: ${resume.title}`);
    console.log(
      `Exporting ${(opts.templates || TEMPLATES).length} templates × [${opts.formats.join(',')}] → ${resolve(opts.out)}`
    );

    const result = await renderAllTemplates(resume, {
      outDir: resolve(opts.out),
      formats: opts.formats,
      templates: opts.templates,
      basename: opts.basename,
      fitOnePage: opts.fitOnePage,
    });

    console.log(`Done. OK=${result.ok} FAIL=${result.fail}`);
    console.log(`Output: ${resolve(opts.out)}`);
    if (result.fail > 0) process.exit(2);
    return;
  }

  console.error(`Unknown command: ${opts.cmd}`);
  printHelp();
  process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack || e.message : e);
  process.exit(1);
});

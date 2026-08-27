import type { ParsedResume } from '@/lib/ai/parse-schema';

const SECTION_HEADERS =
  /^(基本信息|个人信息|求职意向|工作经历|工作经验|教育经历|教育背景|自我评价|个人简介|个人总结|专业技能|技能特长|项目经历|项目经验|资格证书|语言能力|证书|技能)\s*$/;

/**
 * Heuristic parser for Chinese (and simple English) resume plain text.
 * Good enough for structured CN resumes; use --ai for messy/scanned docs.
 */
export function heuristicParseResume(raw: string): ParsedResume {
  const text = raw.replace(/\r\n/g, '\n').replace(/\u2028|\u2029/g, '\n').trim();
  const sections = splitSections(text);

  const basic = sections['基本信息'] || sections['个人信息'] || text;
  const personalInfo = parsePersonalInfo(basic, text);

  const intention = sections['求职意向'];
  if (intention) {
    const title = intention.replace(/^求职意向[：:]\s*/, '').split('\n')[0].trim();
    if (title && !personalInfo.jobTitle) personalInfo.jobTitle = title;
  }
  // job title may appear as "求职意向：项目经理" inline in basic block
  const inlineIntention = text.match(/求职意向[：:]\s*([^\n]+)/);
  if (inlineIntention && !personalInfo.jobTitle) {
    personalInfo.jobTitle = inlineIntention[1].trim();
  }

  const workBlock = sections['工作经历'] || sections['工作经验'] || '';
  const eduBlock = sections['教育经历'] || sections['教育背景'] || '';
  const summaryBlock =
    sections['自我评价'] || sections['个人简介'] || sections['个人总结'] || '';
  const skillsBlock = sections['专业技能'] || sections['技能特长'] || sections['技能'] || '';
  const projectBlock = sections['项目经历'] || sections['项目经验'] || '';

  const workExperience = parseWork(workBlock);
  const education = parseEducation(eduBlock);
  const skills = parseSkills(skillsBlock);
  const projects = parseProjects(projectBlock);

  if (!personalInfo.fullName) {
    const m = text.match(/(?:姓名|姓\s*名)[：:\s]*([^\s，,；;]+)/);
    if (m) personalInfo.fullName = m[1].replace(/　/g, '').trim();
  }

  return {
    personalInfo,
    summary: summaryBlock.trim() || undefined,
    workExperience: workExperience.length ? workExperience : undefined,
    education: education.length ? education : undefined,
    skills: skills.length ? skills : undefined,
    projects: projects.length ? projects : undefined,
  };
}

function splitSections(text: string): Record<string, string> {
  const lines = text.split('\n');
  const map: Record<string, string> = {};
  let current = '_preamble';
  const buf: string[] = [];

  const flush = () => {
    map[current] = buf.join('\n').trim();
    buf.length = 0;
  };

  for (const line of lines) {
    const t = line.trim().replace(/[：:]\s*$/, '');
    if (SECTION_HEADERS.test(t)) {
      flush();
      current = t;
      continue;
    }
    // Also catch "求职意向：xxx" as its own section start when alone-ish
    const m = line.match(/^(求职意向)[：:]\s*(.*)$/);
    if (m) {
      flush();
      current = m[1];
      if (m[2]) buf.push(m[2]);
      continue;
    }
    buf.push(line);
  }
  flush();
  return map;
}

function parsePersonalInfo(basic: string, full: string): ParsedResume['personalInfo'] {
  const src = `${basic}\n${full}`;
  const pick = (...patterns: RegExp[]) => {
    for (const re of patterns) {
      const m = src.match(re);
      if (m?.[1]) return m[1].replace(/　/g, ' ').trim();
    }
    return '';
  };

  return {
    fullName: pick(/(?:姓名|姓\s*名)[：:\s]*([^\s|｜，,；;]+)/),
    jobTitle: pick(/(?:求职意向|职位|岗位)[：:\s]*([^\n]+)/),
    gender: pick(/(?:性别|性\s*别)[：:\s]*([男女])/),
    age: pick(/(?:年龄|年\s*龄)[：:\s]*(\d+\s*岁?)/),
    email: pick(/([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i, /(?:邮箱|电子邮箱|邮件)[：:\s]*([^\s]+)/i),
    phone: pick(/(?:电话|手机|联系电话)[：:\s]*([0-9\-+ ]{7,})/, /(1[3-9]\d{9})/),
    location: pick(/(?:现居地址|地址|居住地|现居)[：:\s]*([^\n]+)/),
    educationLevel: pick(/(?:学历|最高学历)[：:\s]*([^\s，,；;\n]+)/),
    yearsOfExperience: pick(/(?:工作年限|工作经验)[：:\s]*([^\s，,；;\n]+)/),
    wechat: pick(/(?:微信|WeChat)[：:\s]*([^\s]+)/i),
    website: '',
    linkedin: '',
    github: '',
  };
}

function normalizeDate(s: string): string {
  const t = s.trim().replace(/[./年]/g, '-').replace(/月/g, '').replace(/日/g, '');
  const m = t.match(/(\d{4})\s*-?\s*(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  const y = t.match(/(\d{4})/);
  return y ? `${y[1]}-01` : t;
}

function parseDateRange(s: string): { startDate: string; endDate: string | null; current: boolean } {
  const cleaned = s.replace(/\s+/g, '');
  const m = cleaned.match(
    /(\d{4}[./\-年]\d{1,2}(?:[./\-月]\d{0,2})?)\s*[–—\-至到]+\s*(至今|现在|今|present|current|\d{4}[./\-年]\d{1,2}(?:[./\-月]\d{0,2})?)/i
  );
  if (!m) {
    return { startDate: '', endDate: null, current: false };
  }
  const startDate = normalizeDate(m[1]);
  const endRaw = m[2];
  const current = /至今|现在|今|present|current/i.test(endRaw);
  return {
    startDate,
    endDate: current ? null : normalizeDate(endRaw),
    current,
  };
}

function parseWork(block: string): NonNullable<ParsedResume['workExperience']> {
  if (!block.trim()) return [];
  // Split entries: lines that look like "公司｜职位　日期" or "公司|职位 日期"
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  const items: NonNullable<ParsedResume['workExperience']> = [];
  let cur: NonNullable<ParsedResume['workExperience']>[number] | null = null;

  const headerRe =
    /^(.+?)[｜|]\s*(.+?)\s+(\d{4}[./\-年].+)$/;

  for (const line of lines) {
    const hm = line.match(headerRe);
    if (hm) {
      if (cur) items.push(cur);
      const dates = parseDateRange(hm[3]);
      cur = {
        company: hm[1].trim(),
        position: hm[2].trim(),
        location: '',
        startDate: dates.startDate,
        endDate: dates.endDate,
        current: dates.current,
        description: '',
        highlights: [],
      };
      continue;
    }
    // Alternate: "公司 职位 2013-05–2017.06" without pipe
    const alt = line.match(/^(.+?)\s{1,4}(.+?)\s+(\d{4}[./\-].+)$/);
    if (alt && /\d{4}/.test(alt[3]) && alt[1].length < 40) {
      if (cur) items.push(cur);
      const dates = parseDateRange(alt[3]);
      cur = {
        company: alt[1].trim(),
        position: alt[2].trim(),
        location: '',
        startDate: dates.startDate,
        endDate: dates.endDate,
        current: dates.current,
        description: '',
        highlights: [],
      };
      continue;
    }
    if (!cur) continue;
    // Body text → highlights / description
    const bullets = line.split(/[；;]/).map((s) => s.trim()).filter(Boolean);
    if (bullets.length > 1) {
      cur.highlights.push(...bullets);
    } else if (line.startsWith('-') || line.startsWith('•') || line.startsWith('–')) {
      cur.highlights.push(line.replace(/^[-•–]\s*/, ''));
    } else if (!cur.description) {
      cur.description = line;
    } else {
      cur.highlights.push(line);
    }
  }
  if (cur) items.push(cur);
  return items;
}

function parseEducation(block: string): NonNullable<ParsedResume['education']> {
  if (!block.trim()) return [];
  const items: NonNullable<ParsedResume['education']> = [];
  for (const line of block.split('\n').map((l) => l.trim()).filter(Boolean)) {
    // 新化第三中学｜高中　2006-09–2009.06
    const m = line.match(/^(.+?)[｜|]\s*(.+?)\s+(\d{4}[./\-].+)$/);
    if (m) {
      const dates = parseDateRange(m[3]);
      items.push({
        institution: m[1].trim(),
        degree: m[2].trim(),
        field: '',
        location: '',
        startDate: dates.startDate,
        endDate: dates.endDate || dates.startDate,
        highlights: [],
      });
      continue;
    }
    const alt = line.match(/^(.+?)\s+(.+?)\s+(\d{4}[./\-].+)$/);
    if (alt) {
      const dates = parseDateRange(alt[3]);
      items.push({
        institution: alt[1].trim(),
        degree: alt[2].trim(),
        field: '',
        location: '',
        startDate: dates.startDate,
        endDate: dates.endDate || dates.startDate,
        highlights: [],
      });
    }
  }
  return items;
}

function parseSkills(block: string): NonNullable<ParsedResume['skills']> {
  if (!block.trim()) return [];
  const skills = block
    .split(/[\n,，、;/|]/)
    .map((s) => s.trim())
    .filter((s) => s && s.length < 40);
  if (!skills.length) return [];
  return [{ name: '技能', skills }];
}

function parseProjects(block: string): NonNullable<ParsedResume['projects']> {
  if (!block.trim()) return [];
  // Very light: treat non-empty paragraphs as project descriptions
  const chunks = block.split(/\n{2,}/).map((c) => c.trim()).filter(Boolean);
  return chunks.map((chunk, i) => {
    const [first, ...rest] = chunk.split('\n');
    return {
      name: first.slice(0, 80) || `项目${i + 1}`,
      description: rest.join('\n') || first,
      technologies: [],
      highlights: rest.filter(Boolean),
    };
  });
}

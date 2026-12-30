const artwork = {
  inspect: <><path d="M10 19H5.5A2.5 2.5 0 0 1 3 16.5v-10A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5V11M3 8.5h18M8.5 8.5V19"/><path d="m13 16.5 2.8 2.8 5.7-6"/></>,
  notes: <><path d="M14 2.5H7A2.5 2.5 0 0 0 4.5 5v14A2.5 2.5 0 0 0 7 21.5h10a2.5 2.5 0 0 0 2.5-2.5V8z"/><path d="M14 2.5V7a1 1 0 0 0 1 1h4.5Z"/><path d="M8.5 12.3h7m-7 4h5"/></>,
  architecture: <><path d="M12 8v4m-6.5 3.5v-2A1.5 1.5 0 0 1 7 12h10a1.5 1.5 0 0 1 1.5 1.5v2"/><rect x="8.5" y="2.5" width="7" height="5.5" rx="1.5"/><rect x="2.5" y="15.5" width="6" height="5.5" rx="1.5"/><rect x="15.5" y="15.5" width="6" height="5.5" rx="1.5"/></>,
  quill: <><path d="M6 18v-6.5l7.1-7.1a4.6 4.6 0 0 1 6.5 6.5l-2.8 2.8h-4l2 2-2.3 2.3Z"/><path d="M2.8 21.2 14 10"/></>,
  folder: <><path d="M2.5 7V6A2 2 0 0 1 4.5 4h4l2.6 2.7h8.4a2 2 0 0 1 2 2v9.2a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2ZM2.5 10h19"/></>,
  book: <><path d="M12 6c-2.8-1.6-6.4-2-10-1v14c3.6-1.1 7.2-.7 10 1 2.8-1.7 6.4-2.1 10-1V5c-3.6-1-7.2-.6-10 1Zm0 0v14"/></>,
  globe: <><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>,
  search: <><circle cx="10" cy="10" r="6.6"/><path d="m15 15 6 6"/></>,
  terminal: <><rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/></>,
  chip: <><rect x="5" y="5" width="14" height="14" rx="3"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/></>,
  agent: <><rect x="3" y="7" width="18" height="13" rx="4"/><path d="M12 7V3H9M8 12v3m8-3v3M1 12v3m22-3v3"/></>,
  plug: <><path d="M8 7V2m8 5V2M5 7h14v4a7 7 0 0 1-14 0zM12 18v4M3 7h18"/></>,
  server: <><rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h1M7 17.5h1"/></>,
  spark: <><path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z"/></>,
  config: <><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/></>,
  right: <><path d="m9 6 6 6-6 6"/></>,
};

export type ConfigIconName = keyof typeof artwork;

// Use the public name alone. Descriptions, credentials and local paths never determine an icon.
// Latin terms match whole words of the name, so "information" is not "format",
// "explain" is not "plan" and "oauth" is not "author".
const topics: [RegExp, ConfigIconName][] = [
  [/文件|\b(?:files?|filesystem|folders?|fs)\b/, "folder"],
  [/文档|\b(?:docs?|documentation|reference|manual|wiki)\b/, "book"],
  [/界面|布局|交互|无障碍|\b(?:ui|ux|a11y|frontend)\b/, "inspect"],
  [/浏览器|网页|\b(?:web|browser?|browsing|playwright|puppeteer)\b/, "globe"],
  [/发布|版本|日志|\b(?:release|releases|changelog|notes?|plans?|planner|planning)\b/, "notes"],
  [/代码库|架构|模块|\b(?:codebase|architect\w*|modules?|dependenc\w*)\b/, "architecture"],
  [/撰写|写作|文案|润色|\b(?:writ\w*|rewrite|copyedit\w*|editor|authoring)\b/, "quill"],
  [/命令|脚本|编程|代码|\b(?:code|coding|scripts?|shell|cli|bash|powershell|terminal|format\w*)\b/, "terminal"],
  [/搜索|检索|查找|\b(?:find|search\w*|lookup|explor\w*)\b/, "search"],
  [/数据库|\b(?:database|\w*sql|sqlite|postgres\w*|redis|mongo\w*)\b/, "server"],
];

function words(name: string) {
  return name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[-_./:@\s]+/g, " ");
}

export function ConfigIcon({ icon, name }: { icon: ConfigIconName; name?: string }) {
  const text = name && words(name);
  const kind = text ? topics.find(([pattern]) => pattern.test(text))?.[1] ?? icon : icon;
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" className="config-icon">
      {artwork[kind]}
    </svg>
  );
}

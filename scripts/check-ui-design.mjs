import { readdir, readFile, access } from 'node:fs/promises';
import { resolve, relative, dirname, extname } from 'node:path';
import { parsers as cssParsers } from 'prettier/plugins/postcss';
import { parsers } from 'prettier/plugins/typescript';
import { checkHtml, checkInlineStyles } from './tailwind-rules.mjs';

const root = resolve('.');
function staticClasses(node, helpers) {
  if (!node) return [];
  if (typeof node.value === 'string') return [node.value];
  if (node.type === 'JSXExpressionContainer' || node.type.startsWith('TS'))
    return staticClasses(node.expression, helpers);
  if (node.type === 'TemplateLiteral')
    return [
      ...node.quasis.map((part) => part.value.cooked ?? ''),
      ...node.expressions.flatMap((expression) => staticClasses(expression, helpers)),
    ];
  if (node.type === 'ConditionalExpression')
    return [...staticClasses(node.consequent, helpers), ...staticClasses(node.alternate, helpers)];
  if (node.type === 'LogicalExpression')
    return [
      ...(node.operator === '&&' ? [] : staticClasses(node.left, helpers)),
      ...staticClasses(node.right, helpers),
    ];
  if (node.type === 'ArrayExpression')
    return node.elements.flatMap((element) => staticClasses(element, helpers));
  if (node.type === 'ObjectExpression')
    return node.properties.flatMap((property) => staticClasses(property.key, helpers));
  if (node.type === 'CallExpression' && helpers.has(node.callee.name))
    return node.arguments.flatMap((argument) => staticClasses(argument, helpers));
  return [];
}

function utilityWithoutModifiers(token) {
  let depth = 0;
  let start = 0;
  for (let index = 0; index < token.length; index++) {
    if ('[('.includes(token[index])) depth++;
    else if ('])'.includes(token[index])) depth--;
    else if (token[index] === ':' && depth === 0) start = index + 1;
  }
  return token.slice(start).replace(/^!|!$/g, '');
}

function changesCorners(utility) {
  return (
    /^rounded(?:-|$)/.test(utility) ||
    /^\[(?:corner-shape|border-(?:[\w-]+-)?radius|--radius-(?:detail|control|content|panel)|--[\w-]+-radius|--(?:card-control|panel-control|panel-dialog)-inset):/.test(
      utility,
    )
  );
}

const cornerIssues = [];
const radiusProperty =
  /^(?:border(?:[A-Z]\w*)?Radius|corner(?:[A-Z]\w*)?Shape|border-(?:[\w-]+-)?radius|corner-(?:[\w-]+-)?shape)$/;
const radiusVariable = /^--(?:radius(?:-[\w-]+)?|[\w-]+-radius|frame-stroke)$/;
const shapeSource = /\b\w+(?:Shape|Surface)Classes\b|\[corner-shape:(?:squircle|inherit)\]/;
const radiusToken = /--(?:radius-(?:detail|control|content|panel)|[\w-]+-radius)\b/;

function roundGeometry(classes) {
  const tokens = classes.split(/\s+/);
  return (
    tokens.some((token) =>
      /^(?:size-\d+(?:\.\d+)?|aspect-square|[wh]-(?:0\.\d+|[12](?:\.\d+)?))$/.test(token),
    ) ||
    tokens.some(
      (token) => /^w-\d+(?:\.\d+)?$/.test(token) && tokens.includes('h-' + token.slice(2)),
    )
  );
}

function joinedCorner(owner, token) {
  switch (owner) {
    case 'joinedSurfaceClasses':
      return (
        token === 'data-[joined=top]:rounded-t-none' ||
        token.startsWith('data-[joined=start]:rounded-s-')
      );
    case 'buttonVariants':
      return (
        token === 'in-data-[slot=card]:data-[joined=flush]:rounded-none' ||
        token === 'in-[table]:data-[joined=flush]:rounded-none'
      );
    case 'SplitButtonGroup':
      return (
        token === '[&_button:not([data-menu-trigger])]:rounded-e-none' ||
        token === '[&_button[data-menu-trigger]]:rounded-s-none'
      );
    case 'tableViewportClasses':
      return token === 'has-[+.table-overflow-hint]:rounded-b-none';
    case 'InputGroupInput':
    case 'InputGroupTextarea':
    case 'badgeVariants':
      return token === 'rounded-none';
    case 'TabsTrigger':
      return token === 'group-data-[variant=line]/tabs-list:rounded-none';
    case 'CardHeader':
      return token === 'rounded-t-(--card-inner-radius)';
    case 'DialogFooter':
    case 'AlertDialogFooter':
      return token === 'rounded-b-[inherit]';
    case 'SheetContent':
      return (
        token === 'rounded-none' ||
        /^data-\[side=(bottom|top|left|right)\]:rounded-[tblr]-\(--radius-panel\)$/.test(token)
      );
    case 'ToggleGroupItem':
      return (
        token === 'group-data-[spacing=0]/toggle-group:rounded-none' ||
        /^group-data-(horizontal|vertical)\/toggle-group:data-\[spacing=0\]:(first|last):rounded-[lrtb]-\(--radius-control\)$/.test(
          token,
        )
      );
    default:
      return false;
  }
}

function cornerViolation(token, continuous, owner, circular) {
  const utility = utilityWithoutModifiers(token);
  if (/^\[(?:border-(?:[\w-]+-)?radius|corner-[\w-]+-shape):/.test(utility))
    return 'Use a shared continuous shape instead of a CSS radius override';
  if (
    /^\[corner-shape:/.test(utility) &&
    !(
      utility === '[corner-shape:squircle]' ||
      utility === '[corner-shape:inherit]' ||
      (circular && utility === '[corner-shape:round]')
    )
  )
    return 'Use squircle for rectangular surfaces';
  if (/^\[--(?:radius(?:-[\w-]+)?|frame-stroke):/.test(utility))
    return 'Define corner tokens in the shared theme';
  if (/^\[--[\w-]+-radius:/.test(utility) && (!owner || !radiusToken.test(utility.split(':')[1])))
    return 'Derive component radii from shared corner tokens';
  if (!/^rounded(?:-|$)/.test(utility)) return;
  const [, side, value] = /^rounded-(?:([trblse]{1,2})-)?(.+)$/.exec(utility) ?? [];
  if ((side || value === 'none') && !joinedCorner(owner, token))
    return 'Only a shared, explicitly joined edge may change individual corners or remove the contour';
  if (value === 'none') return;
  if (value === 'full') {
    if (
      circular ||
      ['Switch', 'Slider', 'Avatar', 'AvatarBadge', 'toggleVariants'].includes(owner) ||
      (owner && token.includes('before:rounded-full'))
    )
      return;
    return 'Reserve rounded-full for circles, narrow tracks and shared control marks';
  }
  if (
    value !== '[inherit]' &&
    (!radiusToken.test(value) || !/^(?:\(--[\w-]+\)|\[(?:var|calc|max|min)\(.+\)\])$/.test(value))
  )
    return 'Use a shared radius token or derive the radius from its inset';
  if (!continuous) return 'Continuous corners need a shared shape or [corner-shape:squircle]';
}

function hasSurfaceOverride(classes) {
  return classes.split(/\s+/).some((token) => {
    const utility = utilityWithoutModifiers(token);
    return (
      changesCorners(utility) ||
      /^(?:bg-(?!clip-)|shadow-|backdrop-|border-(?!0$|transparent$))/.test(utility) ||
      /^ring-(?!inset$|offset-\d+$|\d+$)/.test(utility) ||
      /^outline-(?!none$|hidden$|auto$|solid$|dashed$|dotted$|double$|offset-\d+$|\d+$)/.test(
        utility,
      )
    );
  });
}

async function filesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      if (
        entry.isDirectory() &&
        ['node_modules', 'dist', '.test-data', '.vite'].includes(entry.name)
      )
        return [];
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? filesIn(path) : [path];
    }),
  );
  return nested.flat().sort();
}
const webRoot = resolve('apps/web/src');
const rendererFiles = await filesIn(resolve('apps/web'));
const sourceFiles = rendererFiles.filter((path) => !relative(webRoot, path).startsWith('..'));
const cssBoundaryViolations = [];
for (const path of rendererFiles.filter((path) => /\.html?$/i.test(path))) {
  checkHtml(
    relative(root, path).replaceAll('\\', '/'),
    await readFile(path, 'utf8'),
    cssBoundaryViolations,
  );
}
const jsxFiles = sourceFiles.filter((path) => extname(path) === '.tsx');
const cardUses = [];
const overlayUses = [];
const controlNames = new Set([
  'Button',
  'Input',
  'InputGroup',
  'InputGroupButton',
  'Textarea',
  'SelectTrigger',
  'SelectItem',
  'ContextMenuItem',
  'DropdownMenuItem',
  'Toggle',
  'ToggleGroupItem',
  'TabsList',
  'TabsTrigger',
  'Checkbox',
  'Badge',
  'Item',
  'Avatar',
]);
const overlayNames = new Set([
  'Dialog',
  'DialogContent',
  'AlertDialogContent',
  'SheetContent',
  'PopoverContent',
  'TooltipContent',
  'DropdownMenuContent',
  'DropdownMenuSubContent',
  'SelectContent',
  'ContextMenuContent',
  'ChartTooltipContent',
  'Toaster',
]);
const toggleUses = [];
const featureOverrides = [];
const overlayOverrides = [];
const consumerClassIssues = [];
const paletteColor =
  /^(?:bg|text|border|ring|outline|fill|stroke|decoration|accent|caret)-(?:black\b|white\b|(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-\d+\b|\[#(?:[a-f\d]{3,8})\])/i;
const retiredVariants = [];
for (const path of sourceFiles.filter((entry) => /\.[cm]?[jt]sx?$/i.test(entry))) {
  const file = relative(root, path).replaceAll('\\', '/');
  const shared =
    file.startsWith('apps/web/src/components/ui/') || file.endsWith('/lib/surfaces.ts');
  const source = await readFile(path, 'utf8');
  const ast = parsers.typescript.parse(source, { filepath: path });
  const checkStyle = checkInlineStyles(file, cssBoundaryViolations);
  const aliases = new Set();
  const overlayAliases = new Set();
  const controlAliases = new Set();
  const tabAliases = new Set();
  const classHelpers = new Set(['cn', 'clsx', 'classnames']);
  for (const statement of ast.body) {
    if (statement.type !== 'ImportDeclaration') continue;
    for (const entry of statement.specifiers)
      if (entry.type === 'ImportSpecifier' && entry.imported.name === 'cn')
        classHelpers.add(entry.local.name);
    if (!/(?:^|\/)ui(?:\/[\w-]+)?$/.test(statement.source.value)) continue;
    for (const entry of statement.specifiers) {
      if (entry.type === 'ImportSpecifier' && entry.imported.name === 'Card')
        aliases.add(entry.local.name);
      if (entry.type === 'ImportSpecifier' && overlayNames.has(entry.imported.name))
        overlayAliases.add(entry.local.name);
      if (
        entry.type === 'ImportSpecifier' &&
        ['TabsList', 'TabsTrigger'].includes(entry.imported.name)
      )
        tabAliases.add(entry.local.name);
      if (entry.type === 'ImportSpecifier' && controlNames.has(entry.imported.name))
        controlAliases.add(entry.local.name);
    }
  }
  const visited = new WeakSet();
  const visit = (node, continuous = false, owner, roundParent = false) => {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);
    checkStyle(node);
    if (node.type === 'JSXElement') {
      const attribute = (key) =>
        node.openingElement.attributes.find((attr) => attr.name?.name === key)?.value;
      const classes = staticClasses(attribute('className'), classHelpers).join(' ');
      roundParent =
        attribute('data-slot')?.value === 'preview-composer' ||
        roundGeometry(classes) ||
        (roundParent && /(?:^|\s)(?:inset(?:-y)?-0|h-full|h-\[\d+%\])(?:$|\s)/.test(classes));
    }
    if (shared && (node.type === 'FunctionDeclaration' || node.type === 'VariableDeclarator'))
      owner = node.id?.name;
    if (
      node.type === 'CallExpression' &&
      (classHelpers.has(node.callee.name) || node.callee.name === 'cva')
    )
      continuous = shapeSource.test(source.slice(...node.range));
    const literal =
      node.type === 'TemplateElement'
        ? node.value.cooked
        : node.type === 'Literal'
          ? node.value
          : null;
    if (typeof literal === 'string' && /rounded|radius|corner-shape|frame-stroke/.test(literal)) {
      const shape = continuous || shapeSource.test(literal);
      const circular = roundParent || roundGeometry(literal);
      for (const token of literal.split(/\s+/)) {
        const reason = cornerViolation(token, shape, owner, circular);
        if (reason) cornerIssues.push({ file, line: node.loc.start.line, token, reason });
      }
    }
    if (node.type === 'Property') {
      const prop = node.key.name ?? node.key.value;
      if (radiusProperty.test(prop) || radiusVariable.test(prop))
        cornerIssues.push({
          file,
          line: node.loc.start.line,
          prop,
          reason: 'Use shared shapes instead of inline corner styles',
        });
    }
    if (node.type === 'JSXOpeningElement') {
      const name = node.name.name;
      const attributes = node.attributes.filter((entry) => entry.type === 'JSXAttribute');
      const textAttribute = (name) => {
        const attribute = attributes.find((entry) => entry.name.name === name);
        return typeof attribute?.value?.value === 'string' ? attribute.value.value : null;
      };
      const className = attributes.find((attribute) => attribute.name.name === 'className')?.value;
      const entry = {
        file,
        line: node.loc?.start.line ?? source.slice(0, node.range?.[0] ?? 0).split('\n').length,
        component: name,
        classes: staticClasses(className, classHelpers).join(' '),
      };
      if (!entry.file.startsWith('apps/web/src/components/ui/')) {
        const classes = entry.classes.split(/\s+/).map(utilityWithoutModifiers);
        if (controlAliases.has(name) && classes.some(changesCorners)) {
          consumerClassIssues.push({
            ...entry,
            reason: 'Derive control corners inside the shared component',
          });
        }
        if (
          tabAliases.has(name) &&
          (/\[role=['"]?tab['"]?\]/.test(entry.classes) || /hover:\S+!/.test(entry.classes))
        )
          consumerClassIssues.push({
            ...entry,
            reason: 'Keep tab sizing and interactive states in the shared tabs component',
          });
        if (
          controlAliases.has(name) &&
          textAttribute('data-joined') === 'flush' &&
          !classes.some((utility) => utility === 'w-full' || utility === 'size-full')
        )
          consumerClassIssues.push({
            ...entry,
            reason: 'Flush controls must fill their parent edge',
          });
        const colors = classes.filter((token) => paletteColor.test(token));
        if (colors.length)
          consumerClassIssues.push({ ...entry, reason: 'Use semantic colors', colors });
        if (
          className?.expression?.type === 'TemplateLiteral' &&
          className.expression.expressions.some(
            (x) => x.type === 'ConditionalExpression' || x.type === 'LogicalExpression',
          )
        )
          consumerClassIssues.push({ ...entry, reason: 'Compose conditional utilities with cn' });
        if (overlayAliases.has(name) && classes.some((token) => /^-?z-(?:\d+|\[|\()/.test(token)))
          consumerClassIssues.push({ ...entry, reason: 'Use the shared overlay stacking order' });
      }
      if (aliases.has(name)) {
        cardUses.push(entry);
        if (textAttribute('variant') === 'settings') retiredVariants.push(entry);
        if (hasSurfaceOverride(entry.classes)) featureOverrides.push(entry);
      }
      if (overlayAliases.has(name)) {
        overlayUses.push(entry);
        if (hasSurfaceOverride(entry.classes)) overlayOverrides.push(entry);
      }
      if (name === 'ToggleGroup') {
        const variant = textAttribute('variant');
        toggleUses.push({ ...entry, variant });
        if (variant === 'appearance') retiredVariants.push(entry);
      }
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child))
        child.forEach((item) => visit(item, continuous, owner, roundParent));
      else visit(child, continuous, owner, roundParent);
    }
  };
  visit(ast);
}
const surfaceClasses = new Set(
  [...cardUses, ...overlayUses].flatMap((entry) => entry.classes.split(/\s+/)).filter(Boolean),
);
const cssOverrides = [];
const baseSelectors = new Set([
  '*',
  'html',
  'body',
  '::selection',
  'button:not(:disabled)',
  "[role='button']:not([aria-disabled='true'])",
]);
const sharedDeclarations = new Map([
  ['[popover]:not(:popover-open)', ['display']],
  ['[hidden]', ['display']],
  ['*', ['scrollbar-color', 'scrollbar-width']],
]);

function sharedDeclaration(selector, prop, accessibility) {
  if (
    /^(?::root|\.theme-palette)(?:\.dark|\[data-(?:mode|theme|elo-color-scheme|window-controls-overlay)='[\w-]+'\])?$/.test(
      selector,
    )
  )
    return prop.startsWith('--') || prop === 'color-scheme';
  if (/^::-webkit-scrollbar(?:-[\w-]+)?(?::[\w-]+)*$/.test(selector)) return true;
  if (selector === '.panel-dialog .dialog-body::-webkit-scrollbar-track:vertical')
    return prop === 'margin-block';
  if (prop === '-webkit-app-region')
    return ['button', 'a', 'input', 'select', 'textarea'].includes(selector);
  if (
    accessibility &&
    ['*', '*::before', '*::after'].includes(selector) &&
    /^(animation-|transition-|scroll-behavior)/.test(prop)
  )
    return true;
  return sharedDeclarations.get(selector)?.includes(prop) ?? false;
}

function selectorsOf(rule) {
  return rule.selector.nodes?.map((selector) => String(selector).trim()) ?? [rule.raws.selector];
}

function documentBase(ancestors) {
  const [layer, rule] = ancestors;
  return (
    ancestors.length === 2 &&
    layer.name === 'layer' &&
    layer.raws.params === 'base' &&
    rule.type === 'css-rule' &&
    selectorsOf(rule).every((s) => baseSelectors.has(s))
  );
}

function accessibilityMedia(node) {
  return (
    node.name === 'media' &&
    /^\(\s*(?:forced-colors\s*:\s*active|prefers-reduced-motion\s*:\s*reduce)\s*\)$/.test(
      node.raws.params,
    )
  );
}

const cssFiles = rendererFiles.filter((entry) =>
  /\.(?:css|[ps]css|sass|less|styl|stylus|postcss)$/i.test(entry),
);
const stylesheets = new Set(['styles/index.css', 'styles/layout.css', 'recorder.css']);
const themeImports = new Set([
  'tailwindcss',
  'tw-animate-css',
  'shadcn/tailwind.css',
  '@fontsource-variable/geist',
  './layout.css',
]);

for (const path of cssFiles) {
  const sheet = relative(webRoot, path).replaceAll('\\', '/');
  const file = relative(root, path).replaceAll('\\', '/');
  const recorder = sheet === 'recorder.css';
  if (!stylesheets.has(sheet)) {
    cssBoundaryViolations.push({
      file,
      reason: 'Keep renderer styles in Tailwind classes or a reviewed shared/native stylesheet.',
    });
    continue;
  }
  const css = await readFile(path, 'utf8');
  const ast = cssParsers.css.parse(css, { filepath: path });
  function visit(node, ancestors) {
    const line = node.source.start.line;
    if (node.name === 'import' || node.name === 'source') {
      const params = node.raws.params.replaceAll('"', "'");
      const allowed = recorder
        ? (node.name === 'import' && params === "'tailwindcss' source(none)") ||
          (node.name === 'source' && params === "'../recorder.html'")
        : sheet === 'styles/index.css' &&
          node.name === 'import' &&
          themeImports.has(params.slice(1, -1)) &&
          params.startsWith("'") &&
          params.endsWith("'");
      if (!allowed || ancestors.length)
        cssBoundaryViolations.push({
          file,
          line,
          reason: 'Only import approved Tailwind entries and shared dependencies.',
        });
    }
    if (node.name === 'apply' && !(sheet === 'styles/index.css' && documentBase(ancestors)))
      cssBoundaryViolations.push({
        file,
        line,
        reason: '@apply is only for document defaults in @layer base.',
      });
    if (!node.nodes) return;
    const scope = [...ancestors, node];
    const declarations = node.nodes.filter((child) => child.type === 'css-decl');
    if (declarations.length) {
      const rules = scope.filter((part) => part.type === 'css-rule');
      const selectors = rules.flatMap(selectorsOf);
      const accessibility = scope.some(accessibilityMedia);
      if (
        !accessibility &&
        rules.length &&
        selectorsOf(rules.at(-1)).some(
          (s) => /^\.[\w-]+$/.test(s) && surfaceClasses.has(s.slice(1)),
        )
      ) {
        const surface = declarations.filter(({ prop }) =>
          /^(?:background(?:-color)?|border(?:-color|-radius)?|corner-shape|box-shadow|backdrop-filter)$/.test(
            prop,
          ),
        );
        if (surface.length)
          cssOverrides.push({
            file,
            selectors,
            declarations: surface.map(({ prop, raws }) => `${prop}: ${raws.value}`),
          });
      }
      for (const raw of selectors.length ? selectors : [`@${node.name}`]) {
        const selector = raw.replaceAll('"', "'");
        for (const { prop, source } of declarations) {
          if (
            (radiusProperty.test(prop) && !selector.includes('::-webkit-scrollbar')) ||
            (radiusVariable.test(prop) &&
              !(sheet === 'styles/index.css' && (selector === ':root' || selector === '@theme')))
          )
            cornerIssues.push({
              file,
              line: source.start.line,
              selector,
              prop,
              reason: 'Define continuous corners through shared shapes and theme tokens',
            });
        }
        const disallowed = declarations.filter(({ prop }) => {
          if (recorder) return true;
          if (!rules.length)
            return !(
              sheet === 'styles/index.css' &&
              node.name === 'theme' &&
              prop.startsWith('--')
            );
          return rules.length !== 1 || !sharedDeclaration(selector, prop, accessibility);
        });
        if (disallowed.length)
          cssBoundaryViolations.push({
            file,
            line,
            selector,
            properties: disallowed.map(({ prop }) => prop),
            reason: 'Use Tailwind classes for component rules.',
          });
      }
    }
    for (const child of node.nodes) visit(child, scope);
  }
  for (const node of ast.nodes) visit(node, []);
}
const rootNames = await readdir(root);
const markdownFiles = [
  resolve('README.md'),
  ...(rootNames.includes('AGENTS.md') ? [resolve('AGENTS.md')] : []),
  ...(await filesIn(resolve('docs'))).filter((path) => extname(path) === '.md'),
  ...(rootNames.includes('design-system') ? await filesIn(resolve('design-system')) : []).filter(
    (path) => extname(path) === '.md',
  ),
];
const brokenLinks = [];
let checkedLinks = 0;
for (const path of markdownFiles) {
  const markdown = await readFile(path, 'utf8');
  for (const match of markdown.matchAll(/!?\[[^\]]*\]\(([^)\n]+)\)/g)) {
    const target = match[1].replace(/^<|>$/g, '').split('#')[0];
    if (!target || /^[\w-]+:/.test(target)) continue;
    checkedLinks++;
    try {
      await access(resolve(dirname(path), decodeURIComponent(target)));
    } catch {
      brokenLinks.push({ file: relative(root, path), target });
    }
  }
}
const result = {
  sourceFiles: sourceFiles.length,
  reactModules: jsxFiles.length,
  primitiveModules: jsxFiles.filter((path) =>
    relative(root, path).replaceAll('\\', '/').includes('/components/ui/'),
  ).length,
  featureModules: jsxFiles.filter((path) =>
    relative(root, path).replaceAll('\\', '/').includes('/features/'),
  ).length,
  cssModules: cssFiles.length,
  cardSites: cardUses.length,
  overlaySites: overlayUses.length,
  cardConsumers: [...new Set(cardUses.map((entry) => entry.file))],
  cardChoiceSites: toggleUses.filter((entry) => entry.variant === 'card'),
  featureOverrides,
  overlayOverrides,
  consumerClassIssues,
  cornerIssues,
  cssOverrides,
  cssBoundaryViolations,
  retiredVariants,
  documentationFiles: markdownFiles.length,
  checkedLinks,
  brokenLinks,
};
if (
  featureOverrides.length ||
  overlayOverrides.length ||
  consumerClassIssues.length ||
  cornerIssues.length ||
  cssOverrides.length ||
  cssBoundaryViolations.length ||
  retiredVariants.length ||
  brokenLinks.length
) {
  if (process.env.GITHUB_ACTIONS === 'true' && !process.argv.includes('--json')) {
    for (const { file, line = 1, reason, prop, properties } of cssBoundaryViolations) {
      const detail = [prop, ...(properties ?? [])].filter(Boolean).join(', ');
      console.log(`::error file=${file},line=${line},title=Tailwind::${reason} ${detail}`);
    }
  }
  console.error(
    JSON.stringify(
      {
        featureOverrides,
        overlayOverrides,
        consumerClassIssues,
        cornerIssues,
        cssOverrides,
        cssBoundaryViolations,
        retiredVariants,
        brokenLinks,
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(
    `UI design checks passed: ${result.reactModules} React modules, ${result.cssModules} stylesheets, ${result.cardSites} Card sites, ${result.overlaySites} overlay sites, ${result.cardChoiceSites.length} card-choice groups, and ${checkedLinks} local documentation links.`,
  );
}

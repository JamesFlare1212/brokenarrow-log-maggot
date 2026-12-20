import { readdir, readFile, access } from 'node:fs/promises';
import { resolve, relative, dirname, extname } from 'node:path';
import { parsers as cssParsers } from 'prettier/plugins/postcss';
import { parsers } from 'prettier/plugins/typescript';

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
    /^\[(?:corner-shape|border-(?:[\w-]+-)?radius|--radius-(?:detail|control|content|panel)):/.test(
      utility,
    )
  );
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
      const path = resolve(directory, entry.name);
      return entry.isDirectory() ? filesIn(path) : [path];
    }),
  );
  return nested.flat().sort();
}
const webRoot = resolve('apps/web/src');
const sourceFiles = await filesIn(webRoot);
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
for (const path of jsxFiles) {
  const source = await readFile(path, 'utf8');
  const ast = parsers.typescript.parse(source, { filepath: path });
  const aliases = new Set();
  const overlayAliases = new Set();
  const controlAliases = new Set();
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
      if (entry.type === 'ImportSpecifier' && controlNames.has(entry.imported.name))
        controlAliases.add(entry.local.name);
    }
  }
  const visited = new WeakSet();
  const visit = (node) => {
    if (!node || typeof node !== 'object' || visited.has(node)) return;
    visited.add(node);
    if (node.type === 'JSXOpeningElement') {
      const name = node.name.name;
      const attributes = node.attributes.filter((entry) => entry.type === 'JSXAttribute');
      const textAttribute = (name) => {
        const attribute = attributes.find((entry) => entry.name.name === name);
        return typeof attribute?.value?.value === 'string' ? attribute.value.value : null;
      };
      const className = attributes.find((attribute) => attribute.name.name === 'className')?.value;
      const entry = {
        file: relative(root, path).replaceAll('\\', '/'),
        line: node.loc?.start.line ?? source.slice(0, node.range?.[0] ?? 0).split('\n').length,
        component: name,
        classes: staticClasses(className, classHelpers).join(' '),
      };
      if (!entry.file.startsWith('apps/web/src/components/ui/')) {
        const classes = entry.classes.split(/\s+/).map(utilityWithoutModifiers);
        if (
          controlAliases.has(name) &&
          classes.some(
            (token) => changesCorners(token) && !/^rounded(?:-[a-z]+)?-none$/.test(token),
          )
        ) {
          consumerClassIssues.push({
            ...entry,
            reason: 'Derive control corners inside the shared component',
          });
        }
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
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(ast);
}
const surfaceClasses = new Set(
  [...cardUses, ...overlayUses].flatMap((entry) => entry.classes.split(/\s+/)).filter(Boolean),
);
const cssOverrides = [];
const cssBoundaryViolations = [];
const baseSelectors = new Set(['*', 'html', 'body']);
const sharedDeclarations = new Map([
  ['[popover]:not(:popover-open)', ['display']],
  ["[data-slot='field-error']", ['overflow-wrap']],
  ["[data-slot='dialog-content']", ['top', 'max-height']],
  ["[data-slot='alert-dialog-content']", ['top', 'max-height']],
  ['[data-row-action]', ['cursor']],
  ['[data-row-action]:focus-within', ['background']],
  ['button:not(:disabled)', ['cursor']],
  ["[role='button']:not([aria-disabled='true'])", ['cursor']],
]);

function sharedDeclaration(selector, prop) {
  if (prop.startsWith('--') || baseSelectors.has(selector)) return true;
  if ([':root', '#root', '[hidden]', '::selection'].includes(selector)) return true;
  if (/::-webkit-scrollbar(?:-[\w-]+)?(?::[\w-]+)*$/.test(selector)) return true;
  if (prop === '-webkit-app-region') return true;
  if (
    prop === 'color-scheme' &&
    /^(?::root|\.theme-palette)\[data-mode='(?:dark|light)'\]$/.test(selector)
  )
    return true;
  if (selector.startsWith(":root[data-window-controls-overlay='true'] "))
    return ['height', 'min-height', 'padding-right', 'user-select'].includes(prop);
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

const cssFiles = sourceFiles.filter((entry) => extname(entry).toLowerCase() === '.css');

for (const path of cssFiles) {
  const sheet = relative(webRoot, path).replaceAll('\\', '/');
  const file = relative(root, path).replaceAll('\\', '/');
  const shared = sheet.startsWith('styles/');
  const shadowHost = sheet === 'dev/tools.css';
  const recorder = sheet === 'recorder.css';
  if (!shared && !shadowHost && !recorder) {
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
      const accessibility = shared && scope.some(accessibilityMedia);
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
        const disallowed = declarations.filter(({ prop }) => {
          if (shadowHost) return ![':host', ':host::backdrop'].includes(selector);
          if (recorder) return !['html', 'body', '#capture'].includes(selector);
          if (!rules.length)
            return !(
              (node.name === 'theme' && prop.startsWith('--')) ||
              ['font-face', 'property'].includes(node.name)
            );
          return !accessibility && !sharedDeclaration(selector, prop);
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
  cssOverrides.length ||
  cssBoundaryViolations.length ||
  retiredVariants.length ||
  brokenLinks.length
) {
  console.error(
    JSON.stringify(
      {
        featureOverrides,
        overlayOverrides,
        consumerClassIssues,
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

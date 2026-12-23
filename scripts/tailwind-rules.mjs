import { parsers as htmlParsers } from 'prettier/plugins/html';

const runtimeProperties = new Set([
  'width',
  'height',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
  'aspectRatio',
  'left',
  'top',
  'right',
  'bottom',
  'transform',
  'gridTemplateColumns',
  'gridTemplateRows',
  'background',
  'backgroundColor',
  'color',
  'colorScheme',
]);

function name(node) {
  return node?.type === 'Identifier' ? node.name : node?.value;
}

function unwrap(node) {
  while (node?.type === 'JSXExpressionContainer' || node?.type.startsWith('TS'))
    node = node.expression;
  return node;
}

function constant(expression) {
  const node = unwrap(expression);
  if (!node) return false;
  switch (node.type) {
    case 'Literal':
      return node.value != null;
    case 'TemplateLiteral':
      return node.expressions.every(constant);
    case 'UnaryExpression':
      return constant(node.argument);
    case 'BinaryExpression':
      return constant(node.left) && constant(node.right);
    case 'ConditionalExpression':
      return constant(node.consequent) || constant(node.alternate);
    case 'LogicalExpression':
      return constant(node.right);
    default:
      return false;
  }
}

export function checkInlineStyles(file, violations) {
  const objects = new Map();
  const seen = new WeakSet();
  const fail = (node, reason, prop) =>
    violations.push({ file, line: node.loc.start.line, prop, reason });
  function style(expression) {
    const node = unwrap(expression);
    if (!node || seen.has(node)) return;
    seen.add(node);
    if (node.type === 'Identifier') return style(objects.get(node.name));
    if (node.type === 'ConditionalExpression') {
      style(node.consequent);
      style(node.alternate);
    } else if (node.type === 'LogicalExpression') {
      style(node.right);
    } else if (node.type === 'ObjectExpression') {
      for (const item of node.properties) {
        if (item.type === 'SpreadElement') {
          style(item.argument);
          continue;
        }
        const prop = name(item.key);
        if (
          (!runtimeProperties.has(prop) && !String(prop).startsWith('--')) ||
          constant(item.value)
        )
          fail(
            item,
            'Move static styles to Tailwind. Inline values are for measured layout, data colors and runtime variables only.',
            prop,
          );
      }
    } else if (constant(node)) {
      fail(node, 'Use Tailwind classes instead of a style string.');
    }
  }
  const isStyle = (node) => node?.type === 'MemberExpression' && name(node.property) === 'style';
  const dynamicToken = (node) => {
    const key = unwrap(node);
    if (key?.type === 'ConditionalExpression')
      return dynamicToken(key.consequent) && dynamicToken(key.alternate);
    return key?.type === 'Literal' && String(key.value).startsWith('--');
  };
  return function check(node) {
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init)
      objects.set(node.id.name, node.init);
    if (
      (node.type === 'JSXAttribute' && node.name.name === 'style') ||
      (node.type === 'Property' && name(node.key) === 'style')
    )
      style(node.value);
    if (node.type === 'JSXElement' && node.openingElement.name.name === 'style') {
      const shadow =
        file === 'apps/web/src/dev/DevelopmentApp.tsx' &&
        !node.openingElement.attributes.length &&
        node.children.length === 1 &&
        node.children[0].expression?.name === 'toolStyles';
      if (!shadow) fail(node, 'Do not embed stylesheets in JSX.');
    }
    if (node.type === 'AssignmentExpression' && (isStyle(node.left) || isStyle(node.left.object)))
      fail(node, 'Use Tailwind or set a measured CSS variable with style.setProperty().');
    if (node.type !== 'CallExpression') return;
    const method = name(node.callee.property);
    const [first, second] = node.arguments;
    if (
      (method === 'assign' && isStyle(first)) ||
      (method === 'setAttribute' && first?.value === 'style') ||
      (method === 'createElement' && first?.value === 'style') ||
      (method === 'setProperty' &&
        isStyle(node.callee.object) &&
        (!dynamicToken(first) || constant(second)))
    )
      fail(
        node,
        'Use Tailwind classes for DOM styles. Only runtime CSS variables may be assigned.',
      );
  };
}

export function checkHtml(file, source, violations) {
  const root = htmlParsers.html.parse(source, { parser: 'html' });
  function visit(node) {
    if (node.name === 'style' || node.attrs?.some((attr) => attr.name.toLowerCase() === 'style'))
      violations.push({
        file,
        line: node.sourceSpan.start.line + 1,
        reason: 'Use Tailwind classes instead of inline HTML styles.',
      });
    node.children?.forEach(visit);
  }
  visit(root);
}

/**
 * Project-specific ESLint rules replacing prose constraints from AGENTS.md and docs/.
 */

const NATIVEWIND_SHADOW_TOKEN = /(?:^|\s)(?:[a-z0-9-]+:)*shadow(?:-[a-z0-9[\]#/.%]+)?(?=\s|$)/;
const EMOJI_PATTERN = /\p{Extended_Pictographic}/u;
const DIRECT_MOOD_WRITE_METHODS = new Set([
  "create",
  "update",
  "delete",
  "updateNote",
  "updateTimestamp",
]);

function collectClassStrings(node, results) {
  if (!node) return;
  switch (node.type) {
    case "Literal":
      if (typeof node.value === "string") results.push({ node, value: node.value });
      return;
    case "TemplateLiteral":
      for (const quasi of node.quasis) {
        results.push({ node: quasi, value: quasi.value.raw });
      }
      for (const expr of node.expressions) {
        collectClassStrings(expr, results);
      }
      return;
    case "JSXExpressionContainer":
      collectClassStrings(node.expression, results);
      return;
    case "ConditionalExpression":
      collectClassStrings(node.consequent, results);
      collectClassStrings(node.alternate, results);
      return;
    case "LogicalExpression":
      collectClassStrings(node.left, results);
      collectClassStrings(node.right, results);
      return;
    case "BinaryExpression":
      collectClassStrings(node.left, results);
      collectClassStrings(node.right, results);
      return;
    case "ArrayExpression":
      for (const element of node.elements) {
        collectClassStrings(element, results);
      }
      return;
    case "CallExpression":
      for (const arg of node.arguments) {
        collectClassStrings(arg, results);
      }
      if (node.callee?.type === "MemberExpression") {
        collectClassStrings(node.callee.object, results);
      }
      return;
    default:
      return;
  }
}

module.exports = {
  rules: {
    "no-nativewind-shadow": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Disallow NativeWind shadow-* utility classes in favor of inline iOS shadow props + Android elevation.",
        },
        schema: [],
        messages: {
          noShadowClass:
            "Avoid NativeWind shadow utility class '{{token}}'. Use inline iOS shadow props plus Android elevation instead.",
        },
      },
      create(context) {
        return {
          JSXAttribute(node) {
            if (node.name?.type !== "JSXIdentifier" || node.name.name !== "className") {
              return;
            }
            const strings = [];
            collectClassStrings(node.value, strings);
            for (const entry of strings) {
              const match = entry.value.match(NATIVEWIND_SHADOW_TOKEN);
              if (match) {
                context.report({
                  node: entry.node,
                  messageId: "noShadowClass",
                  data: { token: match[0].trim() },
                });
              }
            }
          },
        };
      },
    },

    "no-ui-emoji": {
      meta: {
        type: "problem",
        docs: {
          description: "Disallow emoji characters in UI source files; use Ionicons instead.",
        },
        schema: [],
        messages: {
          noEmoji:
            "Use Ionicons from @expo/vector-icons/Ionicons instead of emoji characters in UI code.",
        },
      },
      create(context) {
        function checkText(node, value) {
          if (typeof value === "string" && EMOJI_PATTERN.test(value)) {
            context.report({ node, messageId: "noEmoji" });
          }
        }
        return {
          JSXText(node) {
            checkText(node, node.value);
          },
          Literal(node) {
            checkText(node, node.value);
          },
          TemplateElement(node) {
            checkText(node, node.value.raw);
          },
        };
      },
    },

    "no-direct-mood-writes": {
      meta: {
        type: "problem",
        docs: {
          description:
            "Require ordinary mood mutations to go through useMoodsStore so history and subscribed queries stay synchronized.",
        },
        schema: [],
        messages: {
          useStore:
            "Use useMoodsStore actions (create/update/remove/restore/updateTimestamp) instead of moodService.{{method}} directly.",
        },
      },
      create(context) {
        return {
          CallExpression(node) {
            const { callee } = node;
            if (
              callee?.type === "MemberExpression" &&
              !callee.computed &&
              callee.object?.type === "Identifier" &&
              callee.object.name === "moodService" &&
              callee.property?.type === "Identifier" &&
              DIRECT_MOOD_WRITE_METHODS.has(callee.property.name)
            ) {
              context.report({
                node: callee,
                messageId: "useStore",
                data: { method: callee.property.name },
              });
            }
          },
        };
      },
    },
  },
};

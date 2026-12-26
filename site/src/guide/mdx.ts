// MDX tags as GuideNH reads them: micromark-extension-mdx-jsx and mdast-util-mdx-jsx (MIT, Titus Wormer) without
// a JS parser, made forgiving as GuideNH's copy is: a tag that goes wrong ends where it went wrong, void elements need
// no "/", a <summary> line keeps its label, and tags left open or closed twice don't stop the page.

/*! Ported from micromark-extension-mdx-jsx and mdast-util-mdx-jsx.

(The MIT License)

Copyright (c) 2020 Titus Wormer <tituswormer@gmail.com> (micromark-extension-mdx-jsx)
Copyright (c) Titus Wormer <tituswormer@gmail.com> (mdast-util-mdx-jsx)

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

import { markdownLineEnding, markdownLineEndingOrSpace, markdownSpace, unicodeWhitespace } from 'micromark-util-character';
import { factorySpace } from 'micromark-factory-space';
import { decodeNamedCharacterReference } from 'decode-named-character-reference';
import type { Code, Construct, Effects, Event, Extension, State, Token, TokenizeContext } from 'micromark-util-types';
import type { CompileContext, Extension as FromMarkdownExtension, Handle, OnEnterError } from 'mdast-util-from-markdown';

// Token types made here: micromark's own list is closed.
declare module 'micromark-util-types' {
  interface TokenTypeMap {
    [type: string]: string;
  }
}

const LT = 60, GT = 62, SLASH = 47, DOT = 46, COLON = 58, EQ = 61, LBRACE = 123, RBRACE = 125, DQ = 34, SQ = 39, DASH = 45;

const idStart = (c: Code) => c !== null && c >= 0 && /[\p{L}$_]/u.test(String.fromCodePoint(c));
const idCont = (c: Code) => c !== null && c >= 0 && (c === DASH || /[\p{L}\p{N}$_\u200c\u200d\p{Mn}\p{Mc}\p{Pc}]/u.test(String.fromCodePoint(c)));
const space = (c: Code) => markdownLineEndingOrSpace(c) || unicodeWhitespace(c);

function names(kind: 'Flow' | 'Text') {
  const t = `mdxJsx${kind}Tag`;
  return {
    tag: t, marker: `${t}Marker`, closing: `${t}ClosingMarker`, selfClosing: `${t}SelfClosingMarker`,
    name: `${t}Name`, primary: `${t}NamePrimary`, memberMarker: `${t}NameMemberMarker`, member: `${t}NameMember`,
    prefixMarker: `${t}NamePrefixMarker`, local: `${t}NameLocal`,
    exprAttr: `${t}ExpressionAttribute`, exprAttrMarker: `${t}ExpressionAttributeMarker`, exprAttrValue: `${t}ExpressionAttributeValue`,
    attr: `${t}Attribute`, attrName: `${t}AttributeName`, attrPrimary: `${t}AttributeNamePrimary`, attrPrefixMarker: `${t}AttributeNamePrefixMarker`,
    attrLocal: `${t}AttributeNameLocal`, init: `${t}AttributeInitializerMarker`,
    literal: `${t}AttributeValueLiteral`, literalMarker: `${t}AttributeValueLiteralMarker`, literalValue: `${t}AttributeValueLiteralValue`,
    expr: `${t}AttributeValueExpression`, exprMarker: `${t}AttributeValueExpressionMarker`, exprValue: `${t}AttributeValueExpressionValue`,
  } as const;
}
type Names = ReturnType<typeof names>;

/** `{...}` with its braces counted. */
function expression(self: TokenizeContext, effects: Effects, ok: State, type: string, markerType: string, chunkType: string, allowLazy: boolean): State {
  let balance = 1, line = 0;
  const atBreak = (code: Code): State | undefined => {
    if (code === null) {
      effects.exit(type);
      return ok(code);
    }
    if (code === RBRACE) {
      if (--balance) {
        effects.enter(chunkType);
        effects.consume(code);
        return inside;
      }
      effects.enter(markerType);
      effects.consume(code);
      effects.exit(markerType);
      effects.exit(type);
      return ok;
    }
    if (markdownLineEnding(code)) {
      effects.enter('lineEnding');
      effects.consume(code);
      effects.exit('lineEnding');
      return atBreak;
    }
    if (self.now().line !== line && !allowLazy && self.parser.lazy[self.now().line]) {
      effects.exit(type);
      return ok(code);
    }
    effects.enter(chunkType);
    return inside(code);
  };
  const inside = (code: Code): State | undefined => {
    if (code === null || code === RBRACE || markdownLineEnding(code)) {
      effects.exit(chunkType);
      return atBreak(code);
    }
    if (code === LBRACE) balance++;
    effects.consume(code);
    return inside;
  };
  return (code) => {
    effects.enter(type);
    effects.enter(markerType);
    effects.consume(code);
    effects.exit(markerType);
    line = self.now().line;
    return atBreak;
  };
}

function factoryTag(self: TokenizeContext, effects: Effects, ok: State, nok: State, allowLazy: boolean, n: Names): State {
  let returnState: State;
  let marker: number | undefined;
  const open: string[] = [];
  const enter = (type: string) => {
    open.push(type);
    effects.enter(type);
  };
  const exit = (type: string) => {
    open.pop();
    effects.exit(type);
  };
  const mark = (type: string, code: Code) => {
    effects.enter(type);
    effects.consume(code);
    effects.exit(type);
  };
  /** Ends the tag at a character that doesn't belong, which goes with it. */
  const recover = (code: Code): State | undefined => {
    while (open.length > 1) exit(open[open.length - 1]);
    if (code === null) {
      exit(n.tag);
      return ok(code);
    }
    effects.enter('mdxJsxRecovery');
    effects.consume(code);
    effects.exit('mdxJsxRecovery');
    exit(n.tag);
    return ok;
  };
  const ws = (code: Code): State | undefined => {
    if (markdownLineEnding(code)) {
      effects.enter('lineEnding');
      effects.consume(code);
      effects.exit('lineEnding');
      return eolAfter;
    }
    if (markdownSpace(code) || unicodeWhitespace(code)) {
      effects.enter('esWhitespace');
      return wsInside(code);
    }
    return returnState(code);
  };
  const wsInside = (code: Code): State | undefined => {
    if (markdownLineEnding(code)) {
      effects.exit('esWhitespace');
      return ws(code);
    }
    if (markdownSpace(code) || unicodeWhitespace(code)) {
      effects.consume(code);
      return wsInside;
    }
    effects.exit('esWhitespace');
    return returnState(code);
  };
  const eolAfter = (code: Code) => (!allowLazy && self.parser.lazy[self.now().line] ? recover(code) : ws(code));
  const then = (s: State, code?: Code) => {
    returnState = s;
    return code === undefined ? ws : ws(code);
  };

  const start = (code: Code) => {
    enter(n.tag);
    mark(n.marker, code);
    return startAfter;
  };
  const startAfter = (code: Code) => (markdownLineEndingOrSpace(code) ? nok(code) : then(nameBefore, code));
  const nameBefore = (code: Code): State | undefined => {
    if (code === SLASH) {
      mark(n.closing, code);
      return then(closingNameBefore);
    }
    if (code === GT) return tagEnd(code);
    if (code !== null && /[A-Za-z]/.test(String.fromCharCode(code))) {
      enter(n.name);
      enter(n.primary);
      effects.consume(code);
      return primaryName;
    }
    return nok(code);
  };
  const closingNameBefore = (code: Code): State | undefined => {
    if (code === GT) return tagEnd(code);
    if (code !== null && /[A-Za-z]/.test(String.fromCharCode(code))) {
      enter(n.name);
      enter(n.primary);
      effects.consume(code);
      return primaryName;
    }
    return nok(code);
  };
  const primaryName = (code: Code): State | undefined => {
    if (idCont(code)) {
      effects.consume(code);
      return primaryName;
    }
    if (code === DOT || code === SLASH || code === COLON || code === GT || code === LBRACE || space(code)) {
      exit(n.primary);
      return then(primaryNameAfter, code);
    }
    return recover(code);
  };
  const primaryNameAfter = (code: Code): State | undefined => {
    if (code === DOT) {
      mark(n.memberMarker, code);
      return then(memberNameBefore);
    }
    if (code === COLON) {
      mark(n.prefixMarker, code);
      return then(localNameBefore);
    }
    if (code === SLASH || code === GT || code === LBRACE || idStart(code)) {
      exit(n.name);
      return attributeBefore(code);
    }
    return recover(code);
  };
  const memberNameBefore = (code: Code): State | undefined => {
    if (!idStart(code)) return recover(code);
    enter(n.member);
    effects.consume(code);
    return memberName;
  };
  const memberName = (code: Code): State | undefined => {
    if (idCont(code)) {
      effects.consume(code);
      return memberName;
    }
    if (code === DOT || code === SLASH || code === GT || code === LBRACE || space(code)) {
      exit(n.member);
      return then(memberNameAfter, code);
    }
    return recover(code);
  };
  const memberNameAfter = (code: Code): State | undefined => {
    if (code === DOT) {
      mark(n.memberMarker, code);
      return then(memberNameBefore);
    }
    if (code === SLASH || code === GT || code === LBRACE || idStart(code)) {
      exit(n.name);
      return attributeBefore(code);
    }
    return recover(code);
  };
  const localNameBefore = (code: Code): State | undefined => {
    if (!idStart(code)) return recover(code);
    enter(n.local);
    effects.consume(code);
    return localName;
  };
  const localName = (code: Code): State | undefined => {
    if (idCont(code)) {
      effects.consume(code);
      return localName;
    }
    if (code === SLASH || code === GT || code === LBRACE || space(code)) {
      exit(n.local);
      return then(localNameAfter, code);
    }
    return recover(code);
  };
  const localNameAfter = (code: Code): State | undefined => {
    if (code === SLASH || code === GT || code === LBRACE || idStart(code)) {
      exit(n.name);
      return attributeBefore(code);
    }
    return recover(code);
  };
  const attributeBefore = (code: Code): State | undefined => {
    if (code === SLASH) {
      mark(n.selfClosing, code);
      return then(selfClosing);
    }
    if (code === GT) return tagEnd(code);
    if (code === LBRACE) return expression(self, effects, (c) => then(attributeBefore, c), n.exprAttr, n.exprAttrMarker, n.exprAttrValue, allowLazy)(code);
    if (idStart(code)) {
      enter(n.attr);
      enter(n.attrName);
      enter(n.attrPrimary);
      effects.consume(code);
      return attributePrimaryName;
    }
    return recover(code);
  };
  const attributePrimaryName = (code: Code): State | undefined => {
    if (idCont(code)) {
      effects.consume(code);
      return attributePrimaryName;
    }
    if (code === SLASH || code === COLON || code === EQ || code === GT || code === LBRACE || space(code)) {
      exit(n.attrPrimary);
      return then(attributePrimaryNameAfter, code);
    }
    return recover(code);
  };
  const attributePrimaryNameAfter = (code: Code): State | undefined => {
    if (code === COLON) {
      mark(n.attrPrefixMarker, code);
      return then(attributeLocalNameBefore);
    }
    if (code === EQ) {
      exit(n.attrName);
      mark(n.init, code);
      return then(valueBefore);
    }
    if (code === SLASH || code === GT || code === LBRACE || space(code) || idStart(code)) {
      exit(n.attrName);
      exit(n.attr);
      return then(attributeBefore, code);
    }
    return recover(code);
  };
  const attributeLocalNameBefore = (code: Code): State | undefined => {
    if (!idStart(code)) return recover(code);
    enter(n.attrLocal);
    effects.consume(code);
    return attributeLocalName;
  };
  const attributeLocalName = (code: Code): State | undefined => {
    if (idCont(code)) {
      effects.consume(code);
      return attributeLocalName;
    }
    if (code === SLASH || code === EQ || code === GT || code === LBRACE || space(code)) {
      exit(n.attrLocal);
      exit(n.attrName);
      return then(attributeLocalNameAfter, code);
    }
    return recover(code);
  };
  const attributeLocalNameAfter = (code: Code): State | undefined => {
    if (code === EQ) {
      mark(n.init, code);
      return then(valueBefore);
    }
    if (code === SLASH || code === GT || code === LBRACE || idStart(code)) {
      exit(n.attr);
      return attributeBefore(code);
    }
    return recover(code);
  };
  const valueBefore = (code: Code): State | undefined => {
    if (code === DQ || code === SQ) {
      enter(n.literal);
      mark(n.literalMarker, code);
      marker = code;
      return quotedStart;
    }
    if (code === LBRACE) {
      return expression(self, effects, (c) => {
        exit(n.attr);
        return then(attributeBefore, c);
      }, n.expr, n.exprMarker, n.exprValue, allowLazy)(code);
    }
    return recover(code);
  };
  const quotedStart = (code: Code): State | undefined => {
    if (code === null) return recover(code);
    if (code === marker) {
      mark(n.literalMarker, code);
      exit(n.literal);
      exit(n.attr);
      marker = undefined;
      return then(attributeBefore);
    }
    if (markdownLineEnding(code)) return then(quotedStart, code);
    enter(n.literalValue);
    return quoted(code);
  };
  const quoted = (code: Code): State | undefined => {
    if (code === null || code === marker || markdownLineEnding(code)) {
      exit(n.literalValue);
      return quotedStart(code);
    }
    effects.consume(code);
    return quoted;
  };
  const selfClosing = (code: Code) => (code === GT ? tagEnd(code) : recover(code));
  const tagEnd = (code: Code) => {
    mark(n.marker, code);
    exit(n.tag);
    return ok;
  };
  return start;
}

const isOpeningSummary = (tag: string) => /^<summary[\s>]/.test(tag) && !tag.endsWith('/>');

const jsxFlow: Construct = {
  name: 'mdxJsxFlowTag',
  concrete: true,
  // The label after <summary> is a paragraph of the summary, so its closing tag is found among its words.
  resolve(events: Event[], context: TokenizeContext) {
    const last = events[events.length - 1];
    if (!last || last[1].type !== 'chunkText') return events;
    const text = last[1], paragraph: Token = { type: 'paragraph', start: { ...text.start }, end: { ...text.end } };
    events.splice(events.length - 2, 2, ['enter', paragraph, context], ['enter', text, context], ['exit', text, context], ['exit', paragraph, context]);
    return events;
  },
  tokenize(effects, ok, nok) {
    const self = this;
    let tagStart = 0;
    const start = (code: Code): State | undefined => {
      tagStart = self.events.length;
      return factoryTag(self, effects, afterTag, nok, false, names('Flow'))(code);
    };
    const afterTag = (code: Code): State | undefined => {
      if (code === null || markdownLineEnding(code)) return ok(code);
      const tag = self.events[tagStart]?.[1];
      if (tag && isOpeningSummary(self.sliceSerialize(tag))) return factorySpace(effects, summaryStart, 'whitespace')(code);
      return factorySpace(effects, after, 'whitespace')(code);
    };
    const summaryStart = (code: Code): State | undefined => {
      if (code === null || markdownLineEnding(code)) return ok(code);
      effects.enter('chunkText', { contentType: 'text' });
      return summary(code);
    };
    const summary = (code: Code): State | undefined => {
      if (code === null || markdownLineEnding(code)) {
        effects.exit('chunkText');
        return ok(code);
      }
      effects.consume(code);
      return summary;
    };
    const after = (code: Code) => (code === LT ? start(code) : code === null || markdownLineEnding(code) ? ok(code) : nok(code));
    return start;
  },
};

const jsxText: Construct = {
  name: 'mdxJsxTextTag',
  tokenize(effects, ok, nok) {
    return factoryTag(this, effects, ok, nok, true, names('Text'));
  },
};

export const mdxJsx: Extension = { flow: { [LT]: jsxFlow }, text: { [LT]: jsxText } };

// ---------------------------------------------------------------- the tree

export interface JsxAttribute { type: 'mdxJsxAttribute' | 'mdxJsxExpressionAttribute'; name?: string; value?: unknown }
interface Tag { name?: string; attributes: JsxAttribute[]; close: boolean; selfClosing: boolean; tokenType: string }
interface State_ { tag?: Tag; stack: Tag[] }

/** A tag that can't be placed; `line` is of the text given to the reader. */
export class TagError extends Error {
  line: number;
  tag: string;
  why: string;
  constructor(line: number, tag: string, why: string) {
    super(`Line ${line}: ${tag} ${why}`);
    this.line = line;
    this.tag = tag;
    this.why = why;
  }
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** &amp; and the like in a quoted value. */
export const decodeEntities = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
  if (e[0] !== '#') {
    const got = decodeNamedCharacterReference(e);
    return got === false ? m : got;
  }
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

export function mdxJsxFromMarkdown(): FromMarkdownExtension {
  const st = (c: CompileContext) => ((c.data as unknown as { mdx?: State_ }).mdx ??= { stack: [] });
  const tag = (c: CompileContext) => st(c).tag!;
  const last = (c: CompileContext) => tag(c).attributes[tag(c).attributes.length - 1];
  const buffer: Handle = function () {
    this.buffer();
  };
  const data: Handle = function (token) {
    this.config.enter.data.call(this, token);
    this.config.exit.data.call(this, token);
  };
  const unwind: OnEnterError = function (closing) {
    if (closing) (this as CompileContext).exit(closing, function (left) {
      if (left) (this as CompileContext).exit(left);
    });
  };
  const enterTag: Handle = function (token) {
    st(this).tag = { attributes: [], close: false, selfClosing: false, tokenType: String(token.type) };
    this.buffer();
  };
  const exitTag: Handle = function (token) {
    const t = tag(this), stack = st(this).stack, tail = stack[stack.length - 1];
    this.resume();
    if (!t.close) {
      const inCell = this.stack[this.stack.length - 1]?.type === 'tableCell';
      const type = token.type === 'mdxJsxTextTag' || inCell ? 'mdxJsxTextElement' : 'mdxJsxFlowElement';
      this.enter({ type, name: t.name ?? null, attributes: t.attributes, children: [] } as never, token, unwind);
    }
    if (!t.close && !t.selfClosing && t.name && VOID.has(t.name)) t.selfClosing = true;
    const top = this.stack[this.stack.length - 1];
    if (t.close && tail && t.name === 'summary' && tail.name === 'summary' && tail.tokenType === 'mdxJsxFlowTag' && token.type === 'mdxJsxTextTag' && top?.type === 'paragraph') {
      // A summary opened as a block ends inside its label's paragraph: close both, and go on with the paragraph after it.
      const stack2 = (this as unknown as { tokenStack: [Token, OnEnterError?][] }).tokenStack;
      const paraOpen = stack2[stack2.length - 1][0];
      this.exit({ ...paraOpen, end: token.start });
      this.exit({ ...token, type: tail.tokenType }, unwind);
      this.enter({ type: 'paragraph', children: [] }, { ...paraOpen, start: token.end });
      stack.pop();
    } else if (t.close) {
      stack.pop();
      try {
        this.exit(token, unwind);
      } catch (e) {
        if (String((e as Error)?.message).startsWith('Cannot close')) throw new TagError(token.start.line, `</${t.name ?? ''}>`, "closes a tag that isn't open");
        throw e;
      }
    } else if (t.selfClosing) this.exit(token, unwind);
    else stack.push(t);
  };
  const on = (kind: 'Flow' | 'Text') => {
    const n = names(kind);
    return {
      enter: {
        [n.tag]: enterTag,
        [n.attr]: function (this: CompileContext) {
          tag(this).attributes.push({ type: 'mdxJsxAttribute', name: '', value: null });
        },
        [n.exprAttr]: function (this: CompileContext) {
          tag(this).attributes.push({ type: 'mdxJsxExpressionAttribute', value: '' });
          this.buffer();
        },
        [n.literal]: buffer,
        [n.expr]: buffer,
      },
      exit: {
        [n.closing]: function (this: CompileContext) {
          tag(this).close = true;
        },
        [n.primary]: function (this: CompileContext, token: Token) {
          tag(this).name = this.sliceSerialize(token);
        },
        [n.member]: function (this: CompileContext, token: Token) {
          tag(this).name += '.' + this.sliceSerialize(token);
        },
        [n.local]: function (this: CompileContext, token: Token) {
          tag(this).name += ':' + this.sliceSerialize(token);
        },
        [n.exprAttr]: function (this: CompileContext) {
          last(this).value = this.resume();
        },
        [n.exprAttrValue]: data,
        [n.attrPrimary]: function (this: CompileContext, token: Token) {
          last(this).name = this.sliceSerialize(token);
        },
        [n.attrLocal]: function (this: CompileContext, token: Token) {
          last(this).name += ':' + this.sliceSerialize(token);
        },
        [n.literal]: function (this: CompileContext) {
          last(this).value = decodeEntities(this.resume());
        },
        [n.literalValue]: data,
        [n.expr]: function (this: CompileContext) {
          last(this).value = { type: 'mdxJsxAttributeValueExpression', value: this.resume() };
        },
        [n.exprValue]: data,
        [n.selfClosing]: function (this: CompileContext) {
          tag(this).selfClosing = true;
        },
        [n.tag]: exitTag,
      },
    };
  };
  const f = on('Flow'), t = on('Text');
  return { canContainEols: ['mdxJsxTextElement'], enter: { ...f.enter, ...t.enter }, exit: { ...f.exit, ...t.exit } } as FromMarkdownExtension;
}

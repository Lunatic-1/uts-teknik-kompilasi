// compiler.js — port JavaScript dari app.py (UTS Teknik Kompilasi).
// Mesin kompilasi yang sama: lexer, parser, analisis semantik, TAC,
// optimizer, kode target, dan simulator TAC. Dijalankan sepenuhnya di
// browser (GitHub Pages), tanpa backend — data contoh dimuat dari EXAMPLES.
(function (root) {
  'use strict';

  const BIN_OPS = ['+', '-', '*', '/'];
  const KEYWORDS = new Set(['int', 'float', 'print']);
  const STAGES = [['lex', '1. Analisis Leksikal'], ['parse', '2. Analisis Sintaks (Parsing)'],
    ['sem', '3. Analisis Semantik'], ['tac', '4. Kode Antara'],
    ['opt', '5. Optimasi Kode'], ['target', '6. Kode Target']];
  const STAGE_NAMES = Object.fromEntries(STAGES);
  const SKIP_TEXT = '(Tahap dilewati karena tahap sebelumnya mengandung kesalahan.)';
  const GRAMMAR = [
    "  program    -> statement*",
    "  statement  -> ('int' | 'float') ID ['=' expr] ';'",
    "              | ID '=' expr ';'",
    "              | 'print' '(' expr ')' ';'",
    "  expr       -> term (('+' | '-') term)*",
    "  term       -> factor (('*' | '/') factor)*",
    "  factor     -> '-' factor | INTEGER | FLOAT | ID | '(' expr ')'",
  ];

  // ---- konstanta numerik: {n: nilai, f: true jika float} ----
  // Python membedakan int dan float; JS hanya punya number, jadi tipenya
  // disimpan di sini agar hasil (7.0 vs 7, pembagian int vs float) sama.
  const C = (n, f) => ({ n, f: !!f });
  const is_const = x => x !== null && typeof x === 'object' && 'n' in x && 'f' in x;

  function fmt(v) {
    if (is_const(v) && v.f) {
      const r = Math.round(v.n * 1e10) / 1e10;
      let s = String(r);
      if (!/[.eE]/.test(s)) s += '.0';
      return s;
    }
    return String(is_const(v) ? v.n : v);
  }
  const fm = x => (is_const(x) ? fmt(x) : x);
  const div_int = (a, b) => Math.trunc(a / b);

  function apply_bin(op, a, b) {
    if (op === '+') return C(a.n + b.n, a.f || b.f);
    if (op === '-') return C(a.n - b.n, a.f || b.f);
    if (op === '*') return C(a.n * b.n, a.f || b.f);
    if (b.n === 0) throw new Error('ZeroDivisionError');
    if (!a.f && !b.f) return C(div_int(a.n, b.n), false);
    return C(a.n / b.n, true);
  }

  // ---- lexer ----
  const TOKEN_SPEC = [
    ['COMMENT', /\/\/[^\n]*/],
    ['FLOAT', /\d+\.\d+/],
    ['INTEGER', /\d+/],
    ['IDENTIFIER', /[A-Za-z_][A-Za-z_0-9]*/],
    ['OPERATOR', /[+\-*/]/],
    ['ASSIGN', /=/],
    ['LPAREN', /\(/],
    ['RPAREN', /\)/],
    ['SEMICOLON', /;/],
    ['NEWLINE', /\n/],
    ['SKIP', /[ \t\r]+/],
    ['MISMATCH', /./],
  ];
  const MASTER_RE = new RegExp(
    TOKEN_SPEC.map(([name, re]) => `(?<${name}>${re.source})`).join('|'), 'gy');

  function lex(src) {
    const tokens = [], errors = [];
    let line = 1, line_start = 0;
    MASTER_RE.lastIndex = 0;
    let m;
    while ((m = MASTER_RE.exec(src)) !== null) {
      const kind = Object.keys(m.groups).find(k => m.groups[k] !== undefined);
      const value = m[0];
      const col = m.index - line_start + 1;
      if (kind === 'NEWLINE') { line++; line_start = m.index + 1; continue; }
      if (kind === 'SKIP' || kind === 'COMMENT') continue;
      if (kind === 'MISMATCH') {
        errors.push({ level: 'ERROR', line, col, msg: `Karakter tidak dikenal '${value}'` });
        continue;
      }
      let k = kind;
      if (kind === 'IDENTIFIER' && KEYWORDS.has(value)) k = 'KEYWORD';
      tokens.push({ kind: k, value, line, col });
    }
    tokens.push({ kind: 'EOF', value: '', line, col: src.length - line_start + 1 });
    return [tokens, errors];
  }

  // ---- parser ----
  const describe = tok => (tok.kind === 'EOF' ? 'akhir berkas' : `'${tok.value}'`);
  class ParseError extends Error {
    constructor(msg, tok) { super(msg); this.msg = msg; this.tok = tok; }
  }
  const Node = (kind, value, children, line, extra) =>
    Object.assign({ kind, value, children, line, dtype: null, vtype: null }, extra || {});

  class Parser {
    constructor(tokens) { this.tokens = tokens; this.i = 0; this.errors = []; }
    cur() { return this.tokens[this.i]; }
    prev() { return this.tokens[this.i - 1] ?? this.tokens[this.tokens.length - 1]; }
    at(kind) { return this.cur().kind === kind; }
    advance() { const t = this.cur(); if (this.i < this.tokens.length - 1) this.i++; return t; }
    expect(kind, label) {
      if (this.at(kind)) return this.advance();
      const cur = this.cur();
      throw new ParseError(`Diharapkan ${label}, ditemukan ${describe(cur)}`, cur);
    }
    expect_semi() {
      if (this.at('SEMICOLON')) return this.advance();
      const cur = this.cur();
      if (['KEYWORD', 'IDENTIFIER', 'EOF'].includes(cur.kind)) {
        const p = this.prev();
        this.errors.push({ line: p.line, col: p.col + p.value.length, msg: "Diharapkan ';' di akhir pernyataan" });
        return null;
      }
      throw new ParseError(`Diharapkan ';' di akhir pernyataan, ditemukan ${describe(cur)}`, cur);
    }
    sync(start) {
      while (!this.at('EOF')) {
        if (this.at('SEMICOLON')) { this.advance(); break; }
        if (this.at('KEYWORD') && this.i > start) break;
        this.advance();
      }
      if (this.i === start && !this.at('EOF')) this.advance();
    }
    parse_program() {
      const stmts = [];
      while (!this.at('EOF')) {
        const start = this.i;
        try { stmts.push(this.statement()); }
        catch (e) {
          if (e instanceof ParseError) {
            this.errors.push({ line: e.tok.line, col: e.tok.col, msg: e.msg });
            this.sync(start);
          } else throw e;
        }
      }
      return Node('Program', null, stmts, 1);
    }
    statement() {
      const tok = this.cur();
      if (tok.kind === 'KEYWORD' && (tok.value === 'int' || tok.value === 'float')) {
        this.advance();
        const name = this.expect('IDENTIFIER', 'nama variabel');
        let init = [];
        if (this.at('ASSIGN')) { this.advance(); init = [this.expr()]; }
        this.expect_semi();
        return Node('Decl', name.value, init, tok.line, { dtype: tok.value });
      }
      if (tok.kind === 'KEYWORD' && tok.value === 'print') {
        this.advance();
        this.expect('LPAREN', "'('");
        const e = this.expr();
        this.expect('RPAREN', "')'");
        this.expect_semi();
        return Node('Print', null, [e], tok.line);
      }
      if (tok.kind === 'IDENTIFIER') {
        this.advance();
        this.expect('ASSIGN', "'='");
        const e = this.expr();
        this.expect_semi();
        return Node('Assign', tok.value, [e], tok.line);
      }
      throw new ParseError(`Diharapkan pernyataan, ditemukan ${describe(tok)}`, tok);
    }
    expr() {
      let n = this.term();
      while (this.at('OPERATOR') && ['+', '-'].includes(this.cur().value)) {
        const op = this.advance();
        n = Node('BinOp', op.value, [n, this.term()], op.line);
      }
      return n;
    }
    term() {
      let n = this.factor();
      while (this.at('OPERATOR') && ['*', '/'].includes(this.cur().value)) {
        const op = this.advance();
        n = Node('BinOp', op.value, [n, this.factor()], op.line);
      }
      return n;
    }
    factor() {
      const tok = this.cur();
      if (tok.kind === 'OPERATOR' && tok.value === '-') {
        this.advance();
        return Node('UnOp', '-', [this.factor()], tok.line);
      }
      if (tok.kind === 'INTEGER') { this.advance(); return Node('Num', C(parseInt(tok.value, 10), false), [], tok.line, { vtype: 'int' }); }
      if (tok.kind === 'FLOAT') { this.advance(); return Node('Num', C(parseFloat(tok.value), true), [], tok.line, { vtype: 'float' }); }
      if (tok.kind === 'IDENTIFIER') { this.advance(); return Node('Var', tok.value, [], tok.line); }
      if (tok.kind === 'LPAREN') {
        this.advance();
        const e = this.expr();
        this.expect('RPAREN', "')'");
        return e;
      }
      throw new ParseError(`Diharapkan ekspresi, ditemukan ${describe(tok)}`, tok);
    }
  }

  function tree_lines(node, prefix, last, top) {
    prefix = prefix || ''; last = last === undefined ? true : last; top = top === undefined ? true : top;
    let out, child_prefix;
    if (top) { out = [node_label(node)]; child_prefix = ''; }
    else {
      out = [prefix + (last ? '`-- ' : '|-- ') + node_label(node)];
      child_prefix = prefix + (last ? '    ' : '|   ');
    }
    node.children.forEach((c, i) => {
      out = out.concat(tree_lines(c, child_prefix, i === node.children.length - 1, false));
    });
    return out;
  }
  function node_label(n) {
    if (n.kind === 'Decl') return `Decl [${n.dtype}] ${n.value}`;
    if (n.kind === 'Assign') return `Assign ${n.value}`;
    if (n.kind === 'BinOp' || n.kind === 'UnOp') return `${n.kind} '${n.value}'`;
    if (n.kind === 'Num') return `Num ${fmt(n.value)}`;
    if (n.kind === 'Var') return `Var ${n.value}`;
    return n.kind;
  }

  // ---- analisis semantik ----
  class Semantic {
    constructor() { this.table = new Map(); this.msgs = []; }
    err(line, text) { this.msgs.push({ level: 'ERROR', line, text }); }
    warn(line, text) { this.msgs.push({ level: 'PERINGATAN', line, text }); }
    analyze(prog) {
      for (const st of prog.children) this.stmt(st);
      for (const s of this.table.values())
        if (!s.used) this.warn(s.line, `Variabel '${s.name}' dideklarasikan tetapi tidak pernah dibaca`);
      this.msgs.sort((a, b) => (a.line - b.line) ||
        ((a.level !== 'ERROR' ? 1 : 0) - (b.level !== 'ERROR' ? 1 : 0)));
    }
    check_assign(dtype, vtype, line, name) {
      if (vtype === null || vtype === undefined) return;
      if (dtype === 'int' && vtype === 'float')
        this.err(line, `Ketidaksesuaian tipe: nilai float tidak dapat disimpan ke variabel int '${name}'`);
    }
    stmt(st) {
      if (st.kind === 'Decl') {
        const vt = st.children.length ? this.expr(st.children[0]) : null;
        if (this.table.has(st.value)) {
          this.err(st.line, `Variabel '${st.value}' sudah dideklarasikan pada baris ${this.table.get(st.value).line}`);
          return;
        }
        this.table.set(st.value, { name: st.value, dtype: st.dtype, line: st.line, initialized: !!st.children.length, used: false });
        this.check_assign(st.dtype, vt, st.line, st.value);
      } else if (st.kind === 'Assign') {
        const vt = this.expr(st.children[0]);
        const sym = this.table.get(st.value);
        if (!sym) { this.err(st.line, `Variabel '${st.value}' belum dideklarasikan`); return; }
        this.check_assign(sym.dtype, vt, st.line, st.value);
        sym.initialized = true;
      } else if (st.kind === 'Print') {
        this.expr(st.children[0]);
      }
    }
    expr(n) {
      if (n.kind === 'Num') return n.vtype;
      if (n.kind === 'Var') {
        const sym = this.table.get(n.value);
        if (!sym) { this.err(n.line, `Variabel '${n.value}' belum dideklarasikan`); n.vtype = null; return null; }
        sym.used = true;
        if (!sym.initialized) this.warn(n.line, `Variabel '${n.value}' digunakan sebelum diberi nilai`);
        n.vtype = sym.dtype;
        return n.vtype;
      }
      if (n.kind === 'UnOp') { n.vtype = this.expr(n.children[0]); return n.vtype; }
      if (n.kind === 'BinOp') {
        const lt = this.expr(n.children[0]), rt = this.expr(n.children[1]);
        const right = n.children[1];
        if (n.value === '/' && right.kind === 'Num' && is_const(right.value) && right.value.n === 0)
          this.err(n.line, 'Pembagian dengan nol');
        n.vtype = (lt === null || rt === null) ? null : ((lt === 'float' || rt === 'float') ? 'float' : 'int');
        return n.vtype;
      }
      return null;
    }
  }

  // ---- kode antara (TAC) ----
  function tac_text(ins) {
    if (BIN_OPS.includes(ins.op)) return `${ins.res} = ${fm(ins.a)} ${ins.op} ${fm(ins.b)}`;
    if (ins.op === 'neg') return `${ins.res} = -${fm(ins.a)}`;
    if (ins.op === 'copy') return `${ins.res} = ${fm(ins.a)}`;
    return `print ${fm(ins.a)}`;
  }
  const tac_operands = ins => [ins.a, ins.b].filter(x => typeof x === 'string');

  class Generator {
    constructor(symtab) { this.symtab = symtab; this.code = []; this.temps = new Set(); this.n = 0; }
    new_temp() {
      while (true) {
        this.n++;
        const name = `t${this.n}`;
        if (!this.symtab.has(name)) { this.temps.add(name); return name; }
      }
    }
    emit(op, a, b, res) { this.code.push({ op, a, b, res }); }
    run(prog) {
      for (const st of prog.children) {
        if ((st.kind === 'Decl' || st.kind === 'Assign') && st.children.length)
          this.emit('copy', this.expr(st.children[0]), null, st.value);
        else if (st.kind === 'Print') this.emit('print', this.expr(st.children[0]), null, null);
      }
      return this.code;
    }
    expr(n) {
      if (n.kind === 'Num' || n.kind === 'Var') return n.value;
      if (n.kind === 'UnOp') {
        const a = this.expr(n.children[0]);
        const t = this.new_temp();
        this.emit('neg', a, null, t);
        return t;
      }
      const a = this.expr(n.children[0]), b = this.expr(n.children[1]);
      const t = this.new_temp();
      this.emit(n.value, a, b, t);
      return t;
    }
  }

  function infer_types(code, symtab) {
    const types = new Map([...symtab].map(([n, s]) => [n, s.dtype]));
    const ty = x => is_const(x) ? (x.f ? 'float' : 'int') : (types.get(x) || 'int');
    for (const ins of code) {
      if (ins.res && !types.has(ins.res)) {
        if (BIN_OPS.includes(ins.op))
          types.set(ins.res, (ty(ins.a) === 'float' || ty(ins.b) === 'float') ? 'float' : 'int');
        else types.set(ins.res, ty(ins.a));
      }
    }
    return types;
  }

  function run_tac(code, types) {
    const env = new Map(), out = [];
    const val = x => (is_const(x) ? x : (env.has(x) ? env.get(x) : C(0, false)));
    try {
      for (const ins of code) {
        if (ins.op === 'print') { out.push(fmt(val(ins.a))); continue; }
        let v;
        if (BIN_OPS.includes(ins.op)) v = apply_bin(ins.op, val(ins.a), val(ins.b));
        else if (ins.op === 'neg') { const a = val(ins.a); v = C(-a.n, a.f); }
        else v = val(ins.a);
        if (types.get(ins.res) === 'float') v = C(v.n, true);
        env.set(ins.res, v);
      }
    } catch (e) {
      if (e.message === 'ZeroDivisionError') return [out, env, 'pembagian dengan nol saat eksekusi'];
      throw e;
    }
    return [out, env, null];
  }

  // ---- optimizer ----
  class Optimizer {
    constructor(code, symtab, temps, types) {
      this.code = code.map(i => ({ op: i.op, a: i.a, b: i.b, res: i.res }));
      this.symtab = symtab; this.temps = temps; this.types = types; this.log = [];
    }
    ty(x) { return is_const(x) ? (x.f ? 'float' : 'int') : (this.types.get(x) || 'int'); }
    coerce(res, v) {
      if (this.types.get(res) === 'float' && is_const(v) && !v.f) return C(v.n, true);
      return v;
    }
    note(before, after, techniques) {
      if (before !== after) this.log.push(`[${techniques.join(', ')}]\n      ${before}   ->   ${after}`);
    }
    algebraic(ins) {
      const a = ins.a, b = ins.b;
      const rt = (this.ty(a) === 'float' || this.ty(b) === 'float') ? 'float' : 'int';
      const copy = v => [{ op: 'copy', a: v, b: null, res: ins.res }];
      if (ins.op === '+') {
        if (is_const(a) && a.n === 0 && this.ty(b) === rt) return [copy(b)[0], 'penyederhanaan aljabar: 0 + x = x'];
        if (is_const(b) && b.n === 0 && this.ty(a) === rt) return [copy(a)[0], 'penyederhanaan aljabar: x + 0 = x'];
      } else if (ins.op === '-') {
        if (is_const(b) && b.n === 0 && this.ty(a) === rt) return [copy(a)[0], 'penyederhanaan aljabar: x - 0 = x'];
      } else if (ins.op === '*') {
        if (is_const(a) && a.n === 1 && this.ty(b) === rt) return [copy(b)[0], 'penyederhanaan aljabar: 1 * x = x'];
        if (is_const(b) && b.n === 1 && this.ty(a) === rt) return [copy(a)[0], 'penyederhanaan aljabar: x * 1 = x'];
        if ((is_const(a) && a.n === 0) || (is_const(b) && b.n === 0))
          return [copy(rt === 'float' ? C(0, true) : C(0, false))[0], 'penyederhanaan aljabar: x * 0 = 0'];
      } else if (ins.op === '/') {
        if (is_const(b) && b.n === 1 && this.ty(a) === rt) return [copy(a)[0], 'penyederhanaan aljabar: x / 1 = x'];
      }
      return null;
    }
    fold_and_propagate() {
      const env = new Map(), out = [];
      for (const ins of this.code) {
        const before = tac_text(ins);
        let nw = { op: ins.op, a: ins.a, b: ins.b, res: ins.res };
        const tech = [];
        for (const attr of ['a', 'b']) {
          const v = nw[attr];
          if (typeof v === 'string' && env.has(v)) {
            nw[attr] = env.get(v);
            if (!tech.includes('propagasi konstanta')) tech.push('propagasi konstanta');
          }
        }
        if (BIN_OPS.includes(nw.op)) {
          if (is_const(nw.a) && is_const(nw.b) && !(nw.op === '/' && nw.b.n === 0)) {
            nw = { op: 'copy', a: apply_bin(nw.op, nw.a, nw.b), b: null, res: nw.res };
            tech.push('constant folding');
          } else {
            const r = this.algebraic(nw);
            if (r) { nw = r[0]; tech.push(r[1]); }
          }
        } else if (nw.op === 'neg' && is_const(nw.a)) {
          nw = { op: 'copy', a: C(-nw.a.n, nw.a.f), b: null, res: nw.res };
          tech.push('constant folding');
        }
        if (nw.op === 'copy') {
          if (is_const(nw.a)) { nw.a = this.coerce(nw.res, nw.a); env.set(nw.res, nw.a); }
          else env.delete(nw.res);
        } else if (nw.op !== 'print') env.delete(nw.res);
        this.note(before, tac_text(nw), tech);
        out.push(nw);
      }
      this.code = out;
    }
    coalesce_copies() {
      const uses = new Map();
      for (const ins of this.code)
        for (const x of tac_operands(ins)) uses.set(x, (uses.get(x) || 0) + 1);
      const out = [];
      let i = 0;
      while (i < this.code.length) {
        const ins = this.code[i];
        const nxt = this.code[i + 1];
        if (this.temps.has(ins.res) && nxt && nxt.op === 'copy' && nxt.a === ins.res && (uses.get(ins.res) || 0) === 1) {
          const merged = { op: ins.op, a: ins.a, b: ins.b, res: nxt.res };
          this.log.push(`[eliminasi salinan]\n      ${tac_text(ins)}  ;  ${tac_text(nxt)}   ->   ${tac_text(merged)}`);
          out.push(merged);
          i += 2;
        } else { out.push(ins); i += 1; }
      }
      this.code = out;
    }
    eliminate_dead() {
      const live = new Set();
      for (const ins of this.code) if (ins.res && !this.temps.has(ins.res)) live.add(ins.res);
      const out = [];
      for (let idx = this.code.length - 1; idx >= 0; idx--) {
        const ins = this.code[idx];
        if (ins.op === 'print') {
          for (const x of tac_operands(ins)) live.add(x);
          out.push(ins);
        } else if (ins.res && live.has(ins.res)) {
          live.delete(ins.res);
          for (const x of tac_operands(ins)) live.add(x);
          out.push(ins);
        } else {
          this.log.push(`[eliminasi kode mati]\n      ${tac_text(ins)}   ->   (dihapus)`);
        }
      }
      this.code = out.reverse();
    }
    run() {
      this.fold_and_propagate();
      this.coalesce_copies();
      this.eliminate_dead();
      return [this.code, this.log];
    }
  }

  // ---- kode target ----
  function gen_target(code, symtab, types) {
    const names = [...symtab.keys()];
    for (const ins of code) if (ins.res && !names.includes(ins.res)) names.push(ins.res);
    const ty = x => is_const(x) ? (x.f ? 'float' : 'int') : (types.get(x) || 'int');
    const op = x => (is_const(x) ? `#${fmt(x)}` : x);
    const L = ['; Mesin target hipotetis: register R1, memori bernama, operand \'#\' = konstanta',
      '; Awalan F pada mnemonik menandakan operasi bilangan riil (float)', '', '.DATA'];
    for (const n of names) L.push(`    ${n.padEnd(8)} DW 0        ; ${types.get(n) || 'int'}`);
    L.push('', '.CODE');
    const mnem = { '+': 'ADD', '-': 'SUB', '*': 'MUL', '/': 'DIV' };
    for (const ins of code) {
      L.push(`    ; ${tac_text(ins)}`);
      if (BIN_OPS.includes(ins.op)) {
        const f = (ty(ins.a) === 'float' || ty(ins.b) === 'float') ? 'F' : '';
        L.push(`    LOAD   R1, ${op(ins.a)}`, `    ${(f + mnem[ins.op]).padEnd(6)} R1, ${op(ins.b)}`, `    STORE  ${ins.res}, R1`);
      } else if (ins.op === 'neg') {
        const f = ty(ins.a) === 'float' ? 'F' : '';
        L.push(`    LOAD   R1, ${op(ins.a)}`, `    ${f}NEG    R1`, `    STORE  ${ins.res}, R1`);
      } else if (ins.op === 'copy') {
        L.push(`    LOAD   R1, ${op(ins.a)}`, `    STORE  ${ins.res}, R1`);
      } else {
        const f = ty(ins.a) === 'float' ? 'F' : '';
        L.push(`    LOAD   R1, ${op(ins.a)}`, `    ${f}PRINT  R1`);
      }
    }
    L.push('    HALT');
    return L;
  }

  const numbered = lines => lines.map((s, i) => `${String(i + 1).padStart(3)}  ${s}`);

  // ---- orkestrasi kompilasi ----
  function compile_source(src) {
    const r = { texts: {}, status: {}, detail: {}, error_lines: new Set(), n_tokens: 0 };
    for (const [k] of STAGES) { r.status[k] = 'DILEWATI'; r.detail[k] = '-'; r.texts[k] = SKIP_TEXT; }
    let sim = null;

    const finish = () => {
      const S = ['== RINGKASAN HASIL KOMPILASI ==', '',
        `${'Tahap'.padEnd(32)}${'Status'.padEnd(12)}Keterangan`, '-'.repeat(72)];
      for (const [k, name] of STAGES)
        S.push(`${name.padEnd(32)}${r.status[k].padEnd(12)}${r.detail[k]}`);
      S.push('');
      if (STAGES.every(([k]) => r.status[k] === 'BERHASIL')) S.push('[OK] Kompilasi selesai tanpa kesalahan.');
      else S.push("[ERROR] Kompilasi dihentikan karena terdapat kesalahan. Lihat tab tahap yang berstatus GAGAL.");
      if (sim) {
        S.push('', '== SIMULASI EKSEKUSI KODE ANTARA ==');
        S.push('Keluaran sebelum optimasi : ' + (sim[0].join(', ') || '(kosong)'));
        S.push('Keluaran sesudah optimasi : ' + (sim[1].join(', ') || '(kosong)'));
        S.push((sim[2] ? '[OK] ' : '[ERROR] ') +
          (sim[2] ? 'Hasil sebelum dan sesudah optimasi SAMA (optimasi mempertahankan semantik).'
                  : 'Hasil sebelum dan sesudah optimasi BERBEDA.'));
        if (sim[3]) S.push(`[PERINGATAN] Eksekusi berhenti: ${sim[3]}.`);
      }
      r.texts['summary'] = S.join('\n');
      return r;
    };

    const [tokens, lex_errors] = lex(src);
    r.n_tokens = tokens.length - 1;
    const L = ['== ANALISIS LEKSIKAL ==', `Jumlah token : ${r.n_tokens}`, '',
      `${'No'.padEnd(5)}${'Baris'.padEnd(7)}${'Kol'.padEnd(6)}${'Jenis Token'.padEnd(14)}Lexeme`, '-'.repeat(52)];
    tokens.slice(0, -1).forEach((t, i) => {
      L.push(`${String(i + 1).padEnd(5)}${String(t.line).padEnd(7)}${String(t.col).padEnd(6)}${t.kind.padEnd(14)}${t.value}`);
    });
    for (const e of lex_errors) {
      L.push(`[ERROR] Baris ${e.line}, kolom ${e.col}: ${e.msg}`);
      r.error_lines.add(e.line);
    }
    if (!lex_errors.length) L.push('', '[OK] Seluruh karakter berhasil dikenali.');
    r.texts['lex'] = L.join('\n');
    if (lex_errors.length) {
      r.status['lex'] = 'GAGAL'; r.detail['lex'] = `${lex_errors.length} kesalahan leksikal`;
      return finish();
    }
    r.status['lex'] = 'BERHASIL'; r.detail['lex'] = `${r.n_tokens} token`;

    const parser = new Parser(tokens);
    const prog = parser.parse_program();
    const P = ['== ANALISIS SINTAKS (PARSING) ==', 'Metode : recursive descent (LL(1))', '', 'Tata bahasa:']
      .concat(GRAMMAR).concat(['']);
    if (parser.errors.length) {
      for (const d of parser.errors) {
        P.push(`[ERROR] Baris ${d.line}, kolom ${d.col}: ${d.msg}`);
        r.error_lines.add(d.line);
      }
      r.texts['parse'] = P.join('\n');
      r.status['parse'] = 'GAGAL'; r.detail['parse'] = `${parser.errors.length} kesalahan sintaks`;
      return finish();
    }
    P.push('[OK] Struktur program sesuai tata bahasa.', '', 'Pohon sintaks abstrak (AST):');
    P.push(...tree_lines(prog));
    r.texts['parse'] = P.join('\n');
    r.status['parse'] = 'BERHASIL'; r.detail['parse'] = `${prog.children.length} pernyataan`;

    const sem = new Semantic();
    sem.analyze(prog);
    const errs = sem.msgs.filter(m => m.level === 'ERROR');
    const warns = sem.msgs.filter(m => m.level !== 'ERROR');
    const S = ['== ANALISIS SEMANTIK ==', '', 'Tabel simbol:',
      `${'Nama'.padEnd(12)}${'Tipe'.padEnd(8)}${'Baris'.padEnd(8)}${'Diinisialisasi'.padEnd(16)}Dibaca`, '-'.repeat(54)];
    for (const s of sem.table.values())
      S.push(`${s.name.padEnd(12)}${s.dtype.padEnd(8)}${String(s.line).padEnd(8)}${(s.initialized ? 'ya' : 'tidak').padEnd(16)}${s.used ? 'ya' : 'tidak'}`);
    if (!sem.table.size) S.push('(kosong)');
    S.push('');
    for (const m of sem.msgs) {
      S.push(`[${m.level}] Baris ${m.line}: ${m.text}`);
      if (m.level === 'ERROR') r.error_lines.add(m.line);
    }
    if (!sem.msgs.length) S.push('[OK] Tidak ditemukan masalah semantik.');
    else if (!errs.length) S.push('', '[OK] Tidak ada kesalahan semantik (hanya peringatan).');
    r.texts['sem'] = S.join('\n');
    if (errs.length) {
      r.status['sem'] = 'GAGAL'; r.detail['sem'] = `${errs.length} kesalahan, ${warns.length} peringatan`;
      return finish();
    }
    r.status['sem'] = 'BERHASIL'; r.detail['sem'] = `${sem.table.size} variabel, ${warns.length} peringatan`;

    const gen = new Generator(sem.table);
    const tac = gen.run(prog);
    const types = infer_types(tac, sem.table);
    const T = ['== KODE ANTARA (THREE-ADDRESS CODE) ==', `Jumlah instruksi : ${tac.length}`, ''];
    T.push(...(numbered(tac.map(tac_text)).length ? numbered(tac.map(tac_text)) : ['(tidak ada instruksi)']));
    r.texts['tac'] = T.join('\n');
    r.status['tac'] = 'BERHASIL'; r.detail['tac'] = `${tac.length} instruksi`;

    const opt = new Optimizer(tac, sem.table, gen.temps, types);
    const [optimized, log] = opt.run();
    const O = ['== OPTIMASI KODE ==', '', `Kode antara SEBELUM optimasi (${tac.length} instruksi):`];
    O.push(...(numbered(tac.map(tac_text)).length ? numbered(tac.map(tac_text)) : ['(kosong)']));
    O.push('', `Kode antara SESUDAH optimasi (${optimized.length} instruksi):`);
    O.push(...(numbered(optimized.map(tac_text)).length ? numbered(optimized.map(tac_text)) : ['(kosong)']));
    O.push('', 'Daftar transformasi yang diterapkan:');
    O.push(...(log.map((s, i) => `  ${i + 1}. ${s}`).length ? log.map((s, i) => `  ${i + 1}. ${s}`) : ['  (tidak ada peluang optimasi)']));
    O.push('', `Hasil: ${tac.length} -> ${optimized.length} instruksi (berkurang ${tac.length - optimized.length}).`,
      'Catatan: nilai akhir setiap variabel dianggap teramati, sehingga hanya temporer dan penyimpanan yang tertimpa sebelum dibaca yang dihapus.');
    r.texts['opt'] = O.join('\n');
    r.status['opt'] = 'BERHASIL'; r.detail['opt'] = `${tac.length} -> ${optimized.length} instruksi`;

    const target = gen_target(optimized, sem.table, types);
    r.texts['target'] = ['== KODE TARGET ==', ''].concat(target).join('\n');
    r.status['target'] = 'BERHASIL'; r.detail['target'] = `${target.length} baris`;

    const [out1, env1, e1] = run_tac(tac, types);
    const [out2, env2, e2] = run_tac(optimized, types);
    const vars1 = {}, vars2 = {};
    for (const [k, v] of env1) if (sem.table.has(k)) vars1[k] = v;
    for (const [k, v] of env2) if (sem.table.has(k)) vars2[k] = v;
    const eqVars = (a, b) => {
      const ka = Object.keys(a), kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      return ka.every(k => k in b && a[k].n === b[k].n && a[k].f === b[k].f);
    };
    sim = [out1, out2, JSON.stringify(out1) === JSON.stringify(out2) && eqVars(vars1, vars2) && !!e1 === !!e2, e1 || e2];
    return finish();
  }

  const EXAMPLES = [
    ['Aritmetika dasar', 'int a = 10;\nint b = 20;\nint c = a + b * 2;\nprint(c);\n'],
    ['Peluang optimasi', 'int x = 4;\nint y = x * 1 + 0;\nint z = (2 + 3) * x;\nint w = 8;\nw = 15;\nprint(y);\nprint(z);\nprint(w);\n'],
    ['Tipe int dan float', 'float r = 2.5;\nint n = 4;\nfloat luas = 3.14 * r * r;\nfloat rata = (luas + n) / 2;\nprint(luas);\nprint(rata);\n'],
    ['Ekspresi bertingkat dan unary minus', 'int p = 7;\nint q = -p + 3 * (p - 2);\nint s = q / 2;\nprint(q);\nprint(s);\n'],
    ['Kesalahan leksikal', 'int a = 5;\nint b = a # 3;\nfloat c = 2.5 @ 1;\nprint(b);\n'],
    ['Kesalahan sintaks', 'int a = 10\nint b = (a + 2;\nprint(a b);\n'],
    ['Kesalahan semantik', 'int a = 5;\nint a = 6;\nfloat f = 2.5;\nint g = f * 2;\nk = a + 1;\nprint(m);\nint z = a / 0;\n'],
  ];

  const api = { compile_source, EXAMPLES, STAGES, STAGE_NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CompilerMini = api;
})(typeof window !== 'undefined' ? window : globalThis);

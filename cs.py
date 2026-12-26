import argparse
import sys
from pathlib import Path


def remove_js_comments(content: str) -> str:
    """
    Removes single-line (//) and multi-line (/* ... */) comments from JavaScript code
    while safely preserving strings, template literals, regular expression literals,
    and avoiding leftover blank lines from full-line comments.
    """
    out = []
    i = 0
    n = len(content)

    in_string = None
    in_line_comment = False
    in_block_comment = False
    in_regex = False
    in_char_class = False
    escaped = False
    last_non_ws = None

    expression_starters = {
        '=', '(', '{', '[', ',', ':', ';', '?', '!', '&', '|',
        '+', '-', '*', '%', '^', '~', '<', '>', '\n'
    }

    while i < n:
        char = content[i]

        if not in_string and not in_regex:
            if in_line_comment:
                if char == '\n':
                    in_line_comment = False
                    if out and out[-1] in (' ', '\t', '\r'):
                        j = len(out) - 1
                        while j >= 0 and out[j] in (' ', '\t', '\r'):
                            j -= 1
                        if j < 0 or out[j] == '\n':
                            del out[j + 1:]
                            i += 1
                            continue

                    out.append(char)
                    last_non_ws = '\n'
                i += 1
                continue

            if in_block_comment:
                if char == '*' and i + 1 < n and content[i + 1] == '/':
                    in_block_comment = False
                    i += 2

                    if out and out[-1] == '\n':
                        j = len(out) - 2
                        while j >= 0 and out[j] in (' ', '\t', '\r'):
                            j -= 1
                        if j >= 0 and out[j] == '\n':
                            out.pop()
                else:
                    i += 1
                continue

            if char == '/' and i + 1 < n:
                if content[i + 1] == '/':
                    in_line_comment = True
                    i += 2
                    continue
                elif content[i + 1] == '*':
                    in_block_comment = True
                    i += 2
                    continue

            if char in ("'", '"', '`'):
                in_string = char
                out.append(char)
                last_non_ws = char
                escaped = False
                i += 1
                continue

            if char == '/':
                is_regex = (last_non_ws in expression_starters or last_non_ws is None)
                if is_regex:
                    in_regex = True
                    in_char_class = False
                    escaped = False
                    out.append(char)
                    last_non_ws = char
                    i += 1
                    continue

        elif in_string:
            if escaped:
                escaped = False
            elif char == '\\':
                escaped = True
            elif char == in_string:
                in_string = None

            out.append(char)
            last_non_ws = char if not char.isspace() else last_non_ws
            i += 1
            continue

        elif in_regex:
            if escaped:
                escaped = False
            elif char == '\\':
                escaped = True
            elif not escaped:
                if char == '[' and not in_char_class:
                    in_char_class = True
                elif char == ']' and in_char_class:
                    in_char_class = False
                elif char == '/' and not in_char_class:
                    in_regex = False
                    out.append(char)
                    last_non_ws = char
                    i += 1
                    while i < n and content[i].isalpha():
                        out.append(content[i])
                        i += 1
                    continue

            out.append(char)
            last_non_ws = char if not char.isspace() else last_non_ws
            i += 1
            continue

        out.append(char)
        if not char.isspace():
            last_non_ws = char
        i += 1

    return "".join(out)


def collapse_blank_lines(content: str, max_blank_lines: int = 1) -> str:
    """
    Collapses extra blank/whitespace-only lines outside of single-quoted strings,
    double-quoted strings, and template literals.
    """
    out = []
    i = 0
    n = len(content)

    # Stack entries: quote char ("'", '"', or '`') and brace depth for template expressions
    string_stack = []
    escaped = False
    consecutive_blank_lines = 0
    line_has_non_ws = False
    pending_line_ws = []

    def flush_line(newline_char: str = ""):
        nonlocal consecutive_blank_lines, line_has_non_ws, pending_line_ws
        if not line_has_non_ws:
            consecutive_blank_lines += 1
            if consecutive_blank_lines <= max_blank_lines:
                out.extend(pending_line_ws)
                if newline_char:
                    out.append(newline_char)
        else:
            consecutive_blank_lines = 0
            out.extend(pending_line_ws)
            if newline_char:
                out.append(newline_char)

        pending_line_ws = []
        line_has_non_ws = False

    while i < n:
        char = content[i]

        if string_stack:
            quote, expr_depth = string_stack[-1]

            if escaped:
                escaped = False
                out.append(char)
                i += 1
                continue

            if char == '\\':
                escaped = True
                out.append(char)
                i += 1
                continue

            if quote in ("'", '"'):
                out.append(char)
                if char == quote:
                    string_stack.pop()
                i += 1
                continue

            # Inside template literal (`)
            if expr_depth == 0:
                if char == '`':
                    string_stack.pop()
                    out.append(char)
                elif char == '$' and i + 1 < n and content[i + 1] == '{':
                    string_stack[-1] = ('`', 1)
                    out.append("${")
                    i += 2
                    continue
                else:
                    out.append(char)
                i += 1
                continue
            else:
                # Inside ${ ... } expression of a template literal
                if char in ("'", '"', '`'):
                    string_stack.append((char, 0))
                    out.append(char)
                elif char == '{':
                    string_stack[-1] = ('`', expr_depth + 1)
                    out.append(char)
                elif char == '}':
                    if expr_depth == 1:
                        string_stack[-1] = ('`', 0)
                    else:
                        string_stack[-1] = ('`', expr_depth - 1)
                    out.append(char)
                else:
                    out.append(char)
                i += 1
                continue

        # Outside any string or template literal
        if char in ("'", '"', '`'):
            # Flush any buffered whitespace on the current line before entering literal
            if pending_line_ws:
                out.extend(pending_line_ws)
                pending_line_ws = []
            line_has_non_ws = True
            consecutive_blank_lines = 0
            string_stack.append((char, 0))
            out.append(char)
            i += 1
            continue

        if char == '\r' and i + 1 < n and content[i + 1] == '\n':
            flush_line("\r\n")
            i += 2
            continue

        if char == '\n':
            flush_line("\n")
            i += 1
            continue

        if char in (' ', '\t', '\r'):
            if line_has_non_ws:
                out.append(char)
            else:
                pending_line_ws.append(char)
            i += 1
            continue

        if pending_line_ws:
            out.extend(pending_line_ws)
            pending_line_ws = []
        line_has_non_ws = True
        consecutive_blank_lines = 0
        out.append(char)
        i += 1

    # Flush trailing content if file did not end with a newline
    if pending_line_ws and line_has_non_ws:
        out.extend(pending_line_ws)

    return "".join(out)


def process_directory(directory_path: str, collapse_blank_lines_enabled: bool = False, max_blank_lines: int = 1):
    target_dir = Path(directory_path)
    if not target_dir.is_dir():
        print(f"Error: '{directory_path}' is not a valid directory.")
        sys.exit(1)

    js_files = list(target_dir.rglob("*.js"))
    if not js_files:
        print(f"No .js files found in {directory_path}")
        return

    print(f"Found {len(js_files)} JavaScript file(s). Processing...")

    for file_path in js_files:
        try:
            with open(file_path, 'r', encoding='utf-8') as f:
                original_content = f.read()

            cleaned_content = remove_js_comments(original_content)
            if collapse_blank_lines_enabled:
                cleaned_content = collapse_blank_lines(cleaned_content, max_blank_lines=max_blank_lines)

            with open(file_path, 'w', encoding='utf-8') as f:
                f.write(cleaned_content)

            print(f"Successfully cleaned: {file_path}")
        except Exception as e:
            print(f"Error processing {file_path}: {e}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Remove JS comments and optionally collapse extra blank lines.")
    parser.add_argument("directory_path", help="Target directory containing .js files")
    parser.add_argument(
        "-c", "--collapse-blank-lines",
        action="store_true",
        help="Remove extra blank lines between code lines after comment removal (ignores strings and template literals)."
    )
    parser.add_argument(
        "--max-blank-lines",
        type=int,
        default=1,
        help="Maximum consecutive blank lines to keep when --collapse-blank-lines is enabled (default: 1)."
    )
    args = parser.parse_args()

    process_directory(
        args.directory_path,
        collapse_blank_lines_enabled=args.collapse_blank_lines,
        max_blank_lines=max(0, args.max_blank_lines),
    )
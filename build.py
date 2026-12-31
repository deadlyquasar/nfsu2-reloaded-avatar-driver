"""Puts the parts in src/ together into index.html. Run: python build.py"""
import json, pathlib, re
S = pathlib.Path(__file__).parent / 'src'
read = lambda n: (S / n).read_text(encoding='utf-8')
js = lambda s: json.dumps(s).replace('<', '\\u003c')
widget = read('widget-head.html') + '<script>\n' + read('widget.js') + '</script>\n</body>\n</html>\n'
simplifier = re.sub(r'\nexport \{[^}]*\};?', '\n', read('meshopt_simplifier.js')).replace('</script', '<\\/script')
page = read('page.html')
for mark, text in (('/*MESHOPT*/', simplifier), ('/*FBX*/', read('fbx.js')), ('/*CONVERT*/', read('convert.js')), ('/*TEMPLATE*/null', js(widget)), ('/*STAGE*/null', js(read('stage.js')))):
    assert page.count(mark) == 1, mark
    page = page.replace(mark, text)
(S.parent / 'index.html').write_text(page, encoding='utf-8')
print('index.html:', len(page) // 1024, 'KB')

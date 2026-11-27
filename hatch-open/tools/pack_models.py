"""GLB 모델을 아티팩트가 서빙할 수 있는 .js 모듈로 감싼다 (base64). 사용: python3 tools/pack_models.py"""
import base64, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
for glb in sorted((root / 'assets').glob('*.glb')):
    b64 = base64.b64encode(glb.read_bytes()).decode()
    out = glb.with_suffix('.glb.js')
    out.write_text(f'// 자동 생성: tools/pack_models.py · 원본 {glb.name}\nexport default "{b64}";\n')
    print(out.name, round(out.stat().st_size / 1e6, 2), 'MB')

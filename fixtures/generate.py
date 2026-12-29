"""Makes the answer fixtures. The answers come from SymPy (exact algebra) and every one is checked a second way with
mpmath (numbers), so the app is never tested against its own arithmetic. Run: npm run fixtures. Only the lead changes this."""
import json
from pathlib import Path
import mpmath as mp
import sympy as sp

mp.mp.dps = 30
HERE = Path(__file__).parent
x = sp.symbols('x', real=True)
th = sp.symbols('theta', real=True)
E, pi = sp.E, sp.pi
deg = pi / 180


def acot(u):  # range 0 to pi, as in docs/spec/1-input-language.md
    return pi / 2 - sp.atan(u)


def number(value):
    """A float, or None where there is no real value."""
    try:
        v = complex(sp.N(value, 25))
    except (TypeError, ValueError):
        return None
    if v != v or abs(v) == float('inf') or abs(v.imag) > 1e-15:
        return None
    return v.real


# (what the student types, the same thing for SymPy, angle unit, x values, x values with no real answer)
FUNCTIONS = [
    ('2x + 3', 2*x + 3, 'radians', [-2, 0, 1.5], []),
    ('x^2 - 4x + 3', x**2 - 4*x + 3, 'radians', [-1, 0, 2.5], []),
    ('(x+1)(x-2)(x-3)', (x+1)*(x-2)*(x-3), 'radians', [-1.5, 0.5, 4], []),
    ('-x^2', -x**2, 'radians', [-3, 0, 2], []),
    ('1/x', 1/x, 'radians', [-2, 0.25, 3], [0]),
    ('1/2x', x/2, 'radians', [-2, 3], []),
    ('2^x', 2**x, 'radians', [-3, 0, 2.5], []),
    ('2^-x', 2**(-x), 'radians', [-2, 1.5], []),
    ('x^3 - 3x', x**3 - 3*x, 'radians', [-2, 0.5, 1], []),
    ('3/(x-2) + 1', 3/(x-2) + 1, 'radians', [-1, 1.5, 5], [2]),
    ('sin x', sp.sin(x*deg), 'degrees', [-45, 30, 200], []),
    ('2cos(x + 30)', 2*sp.cos((x+30)*deg), 'degrees', [-30, 15, 90], []),
    ('tan x', sp.tan(x*deg), 'degrees', [-45, 30, 135], [90, 270, -90]),
    ('sin^-1 x', sp.asin(x)*180/pi, 'degrees', [-0.5, 0.2, 0.9], [1.5, -2]),
    ('|x - 2|', sp.Abs(x-2), 'radians', [-1, 1.5, 4], []),
    ('sqrt x', sp.sqrt(x), 'radians', [0.25, 2, 9], [-1]),
    ('√(x + 3)', sp.sqrt(x+3), 'radians', [-2, 0, 1.5], [-4]),
    ('ln x', sp.log(x), 'radians', [0.1, 1, 5], [0, -2]),
    ('log x', sp.log(x)/sp.log(10), 'radians', [0.1, 1, 50], [0, -2]),
    ('log_2 x', sp.log(x)/sp.log(2), 'radians', [0.1, 1, 8], [0, -2]),
    ('e^-x', sp.exp(-x), 'radians', [-1, 0.5, 3], []),
    ('e^2x', E**2*x, 'radians', [-1, 2], []),
    ('x e^(-x)', x*sp.exp(-x), 'radians', [-1, 0.5, 3], []),
    ('e^(-x^2)', sp.exp(-x**2), 'radians', [-1, 0.5, 2], []),
    ('sin^2 x', sp.sin(x)**2, 'radians', [-1, 0.5, 2], []),
    ('sin 2x cos x', sp.sin(2*x)*sp.cos(x), 'radians', [-1, 0.5, 2], []),
    ('x sin x', x*sp.sin(x), 'radians', [-1, 0.5, 2], []),
    ('sec x', sp.sec(x), 'radians', [-1, 0.5, 2], []),
    ('cosec x', sp.csc(x), 'radians', [-1, 0.5, 2], [0]),
    ('cot x', sp.cot(x), 'radians', [-1, 0.5, 2], [0]),
    ('cos^-1 x', sp.acos(x), 'radians', [-0.5, 0.2, 0.9], [1.5]),
    ('tan^-1 x', sp.atan(x), 'radians', [-3, 0.2, 10], []),
    ('sec^-1 x', sp.acos(1/x), 'radians', [-3, 1.5, 10], [0.5, 0]),
    ('cosec^-1 x', sp.asin(1/x), 'radians', [-3, 1.5, 10], [0.5, 0]),
    ('cot^-1 x', acot(x), 'radians', [-3, 0.2, 10], []),
    ('(x^2 + 1)/(x - 1)', (x**2+1)/(x-1), 'radians', [-1, 0.5, 3], [1]),
    ('x/(x^2 - 1)', x/(x**2-1), 'radians', [-2, 0.5, 3], [1, -1]),
    ('ln(x)/x', sp.log(x)/x, 'radians', [0.5, 2, 7], [0, -1]),
    ('x^x', x**x, 'radians', [0.5, 2], []),
    ('sinh x', sp.sinh(x), 'radians', [-2, 0.5, 3], []),
    ('cosh x', sp.cosh(x), 'radians', [-2, 0.5, 3], []),
    ('tanh x', sp.tanh(x), 'radians', [-2, 0.5, 3], []),
    ('sech x', 1/sp.cosh(x), 'radians', [-2, 0.5, 3], []),
    ('cosech x', 1/sp.sinh(x), 'radians', [-2, 0.5, 3], [0]),
    ('coth x', 1/sp.tanh(x), 'radians', [-2, 0.5, 3], [0]),
    ('sinh^-1 x', sp.asinh(x), 'radians', [-2, 0.5, 3], []),
    ('cosh^-1 x', sp.acosh(x), 'radians', [1.5, 3], [0.5, -2]),
    ('tanh^-1 x', sp.atanh(x), 'radians', [-0.5, 0.2, 0.9], [1.5, 1, -1]),
    ('sech^-1 x', sp.acosh(1/x), 'radians', [0.2, 0.9], [1.5, 0, -0.5]),
    ('cosech^-1 x', sp.asinh(1/x), 'radians', [-2, 0.2, 3], [0]),
    ('coth^-1 x', sp.atanh(1/x), 'radians', [-2, 1.5, 3], [0.5, 1]),
    ('sinh x cosh x', sp.sinh(x)*sp.cosh(x), 'radians', [-1, 0.5], []),
]

functions = []
for text, expr, unit, xs, undefined in FUNCTIONS:
    derivative = sp.diff(expr, x)
    f = sp.lambdify(x, expr, 'mpmath')
    samples = []
    for value in xs:
        at = sp.Rational(str(value))
        y, slope = number(expr.subs(x, at)), number(derivative.subs(x, at))
        assert y is not None and slope is not None, (text, value)
        check = float(mp.re(mp.diff(f, mp.mpf(str(value)))))
        assert abs(check - slope) < 1e-9 * max(1, abs(slope)), (text, value, check, slope)
        samples.append({'x': value, 'y': y, 'gradient': slope})
    functions.append({'text': text, 'unit': unit, 'samples': samples, 'undefinedAt': undefined})

# (typed, SymPy, from, to, where it crosses the axis strictly between the limits)
AREAS = [
    ('x^2', x**2, 0, 3, []),
    ('x^2 - 4', x**2 - 4, 0, 3, [2]),
    ('x^3 - 4x', x**3 - 4*x, -2, 2, [0]),
    ('x(x-1)(x-3)', x*(x-1)*(x-3), 0, 3, [1]),
    ('sin x', sp.sin(x), 0, 2*pi, [pi]),
    ('cos x', sp.cos(x), 0, pi, [pi/2]),
    ('-x^2 - 1', -x**2 - 1, -1, 2, []),
    ('1/x', 1/x, 1, 5, []),
    ('ln x', sp.log(x), sp.Rational(1, 2), 3, [1]),
    ('e^-x', sp.exp(-x), 0, 2, []),
    ('sinh x', sp.sinh(x), -1, 2, [0]),
    ('|x - 1| - 1', sp.Abs(x-1) - 1, -1, 4, [0, 2]),
    ('x^2 - 4', x**2 - 4, 3, 0, [2]),
    ('(x-1)^2', (x-1)**2, 0, 2, []),
]
areas = []
for text, expr, a, b, crossings in AREAS:
    low, high = sorted([a, b], key=lambda v: float(v))
    edges = [low, *crossings, high]
    f = sp.lambdify(x, expr, 'mpmath')
    regions = []
    for left, right in zip(edges, edges[1:]):
        exact = sp.integrate(expr.rewrite(sp.Piecewise), (x, left, right))
        points = [mp.mpf(str(sp.N(left, 25))), mp.mpf(str(sp.N(right, 25)))]
        if text.startswith('|') and points[0] < 1 < points[1]:
            points.insert(1, mp.mpf(1))
        assert abs(mp.quad(f, points) - mp.mpf(str(sp.N(exact, 25)))) < 1e-15, (text, left, right)
        v = number(exact)
        regions.append({'from': number(left), 'to': number(right), 'side': 'above' if v > 0 else 'below', 'size': abs(v)})
    above = sum(r['size'] for r in regions if r['side'] == 'above')
    below = sum(r['size'] for r in regions if r['side'] == 'below')
    sign = 1 if low == a else -1
    areas.append({'text': text, 'from': number(a), 'to': number(b), 'regions': regions, 'above': above, 'below': below,
                  'integral': sign * (above - below), 'totalArea': above + below})

POLAR = [
    ('1 + cos θ', 1 + sp.cos(th), 0, 2*pi), ('2', sp.Integer(2), 0, 2*pi), ('θ', th, 0, 2*pi),
    ('cos 2θ', sp.cos(2*th), -pi/4, pi/4), ('1 + 2cos θ', 1 + 2*sp.cos(th), 2*pi/3, 4*pi/3), ('4 sin θ', 4*sp.sin(th), 0, pi),
]
polar = []
for text, r, a, b in POLAR:
    area = number(sp.integrate(sp.expand(r**2), (th, a, b)) / 2)
    f = sp.lambdify(th, r**2 / 2, 'mpmath')
    assert abs(float(mp.quad(f, [mp.mpf(str(sp.N(a, 25))), mp.mpf(str(sp.N(b, 25)))])) - area) < 1e-10, text
    polar.append({'text': 'r = ' + text, 'from': number(a), 'to': number(b), 'area': area})

EXACT = [('0', 0), ('-3', -3), ('3/2', sp.Rational(3, 2)), ('-7/12', -sp.Rational(7, 12)), ('√2', sp.sqrt(2)), ('-2√3', -2*sp.sqrt(3)),
         ('√3/2', sp.sqrt(3)/2), ('5√2/3', 5*sp.sqrt(2)/3), ('π', pi), ('-π/3', -pi/3), ('5π/6', 5*pi/6), ('e', E), ('1/e', 1/E),
         ('e^2', E**2), ('ln 2', sp.log(2)), ('-ln 3', -sp.log(3)), ('(ln 5)/2', sp.log(5)/2)]
exact = [{'text': t, 'value': number(sp.sympify(v))} for t, v in EXACT]

for name, content in {'functions': functions, 'areas': areas, 'polar-areas': polar, 'exact-values': exact}.items():
    (HERE / f'{name}.json').write_text(json.dumps(content, indent=1, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    print(name, len(content))

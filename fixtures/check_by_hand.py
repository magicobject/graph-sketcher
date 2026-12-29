"""Checks by computer the answers in the acceptance tests that were worked out by hand: the features, the inverses and the region
area. It repeats them here on purpose, in SymPy's words, rather than reading the tests. Run it when one of them changes."""
import mpmath as mp
import sympy as sp

mp.mp.dps = 40
x = sp.symbols('x', real=True)
R = sp.Rational
s2 = sp.sqrt(2)
deg = sp.pi / 180


def value(expr, at):
    return complex(sp.N(expr.subs(x, sp.nsimplify(at) if isinstance(at, float) else at), 30))


def close(a, b, what):
    assert abs(complex(a) - complex(b)) < 1e-12, (what, a, b)


# expression, roots, turning points (x, y), inflections (x, y), end lines (gradient, intercept, which end)
FEATURES = [
    (x**2 - 4*x + 3, [1, 3], [(2, -1)], [], []),
    (x**3 - 3*x, [-sp.sqrt(3), 0, sp.sqrt(3)], [(-1, 2), (1, -2)], [(0, 0)], []),
    (3/(x-2) + 1, [-1], [], [], [(0, 1, '+'), (0, 1, '-')]),
    ((x**2+1)/(x-1), [], [(1-s2, 2-2*s2), (1+s2, 2+2*s2)], [], [(1, 1, '+'), (1, 1, '-')]),
    (x*sp.exp(-x), [0], [(1, 1/sp.E)], [(2, 2/sp.E**2)], [(0, 0, '+')]),
    (sp.tan(x), [0, sp.pi], [], [(0, 0), (sp.pi, 0)], []),
    (sp.tanh(x), [0], [], [(0, 0)], [(0, 1, '+'), (0, -1, '-')]),
    (sp.cosh(x), [], [(0, 1)], [], []),
    (sp.cos(sp.pi*x), [R(1, 2), R(3, 2)], [(1, -1)], [(R(1, 2), 0), (R(3, 2), 0)], []),
    (sp.sin(x*deg), [180], [(90, 1)], [(180, 0)], []),
    ((x**2+1)/(3*x), [], [(-1, -R(2, 3)), (1, R(2, 3))], [], [(R(1, 3), 0, '+'), (R(1, 3), 0, '-')]),
    (1/x + R(31416, 10000), [-1/R(31416, 10000)], [], [], [(0, R(31416, 10000), '+')]),
    (sp.atanh(x), [0], [], [(0, 0)], []),
    (x + sp.log(x), [sp.LambertW(1)], [], [], []),
    (x**2 - R(1, 10000), [-R(1, 100), R(1, 100)], [(0, -R(1, 10000))], [], []),
]
for f, roots, turns, inflections, ends in FEATURES:
    for r in roots:
        close(value(f, r), 0, (f, 'root', r))
    for at, y in turns:
        close(value(f, at), sp.N(y, 30), (f, 'height', at))
        close(value(sp.diff(f, x), at), 0, (f, 'gradient', at))
    for at, y in inflections:
        close(value(f, at), sp.N(y, 30), (f, 'height', at))
        close(value(sp.diff(f, x, 2), at), 0, (f, 'second derivative', at))
    for m, c, side in ends:
        assert sp.limit(f - m*x - c, x, sp.oo if side == '+' else -sp.oo) == 0, (f, 'end', side)
close(float(sp.N(sp.LambertW(1), 20)), 0.5671432904097838, 'root of x + ln x')
assert sp.limit((1 - sp.cos(x))/x**2, x, 0) == R(1, 2)

# expression, its stretch, the inverse, the values tried
INVERSES = [
    (2*x + 3, (-10, 10), (x-3)/2, [-4, 0, 5]), (x**2 + 1, (0, 10), sp.sqrt(x-1), [1.5, 2, 10]), (x**2 + 1, (-10, 0), -sp.sqrt(x-1), [1.5, 2, 10]),
    (sp.exp(2*x), (-10, 10), sp.log(x)/2, [0.5, 1, 7]), (sp.log(x-1), (1, 10), sp.exp(x) + 1, [-2, 0, 1]), (5 - x, (-10, 10), 5 - x, [-1, 0, 9]),
    (3/x, (-10, 10), 3/x, [-1, 2, 9]), ((2*x+1)/(x-3), (-10, 10), (3*x+1)/(x-2), [-1, 0, 5]),
    (x**2 - 4*x + 3, (2, 10), 2 + sp.sqrt(x+1), [-0.5, 0, 8]), (x**2 - 4*x + 3, (-10, 2), 2 - sp.sqrt(x+1), [-0.5, 0, 8]),
    (sp.cosh(x), (0, 10), sp.acosh(x), [1.5, 4]), (sp.cosh(x), (-10, 0), -sp.acosh(x), [1.5, 4]),
    (sp.sin(x), (-sp.pi/2, sp.pi/2), sp.asin(x), [-0.5, 0, 0.9]), (sp.sin(x), (sp.pi/2, 3*sp.pi/2), sp.pi - sp.asin(x), [-0.5, 0, 0.9]),
    (sp.Abs(x-2), (-10, 2), 2 - x, [0.5, 3]), (sp.Abs(x-2), (2, 10), x + 2, [0.5, 3]),
    ((x**2-1)**2, (0, 1), sp.sqrt(1 - sp.sqrt(x)), [0.25, 0.5]), ((x**2-1)**2, (1, 10), sp.sqrt(1 + sp.sqrt(x)), [0.25, 4]),
]
for f, (low, high), g, tried in INVERSES:
    for y in tried:
        back = g.subs(x, sp.nsimplify(y))
        close(sp.N(f.subs(x, back), 30), y, (f, g, y))
        assert float(low) - 1e-9 <= float(sp.N(back, 30)) <= float(high) + 1e-9, (f, g, y, 'lands outside the stretch')

height = lambda at: max(mp.mpf(0), min(mp.mpf(20), 10 - (2*at + 1)))
close(mp.quad(height, [-10, -5.5, 4.5, 10]), 190, 'the part of the window above y = 2x + 1')
print('All hand-worked answers agree.')

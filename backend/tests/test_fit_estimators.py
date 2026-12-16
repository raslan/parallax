import numpy as np

from tools import fit_estimators as fit


def _data(n=40, seed=1):
    rng = np.random.default_rng(seed)
    x = np.column_stack(
        [
            rng.uniform(-6, -2, n),  # ln density
            rng.uniform(20, 50, n),  # QP
            rng.uniform(2, 8, n),  # ln duration
            rng.uniform(-2, 0, n),  # ln packet share
        ]
    )
    truth = np.array([-1.0, 0.5, 0.02, 0.1, 0.3])
    return x, truth[0] + x @ truth[1:], truth


def test_the_fit_recovers_known_coefficients_in_the_original_units():
    x, y, truth = _data()

    b = fit.ridge_fit(x, y, lam=1e-9)

    assert np.allclose(b, truth, atol=1e-5)


def test_ridge_pulls_slopes_toward_zero_but_leaves_the_intercept_free():
    x, y, truth = _data()

    b = fit.ridge_fit(x, y, lam=50.0)

    assert abs(b[1]) < abs(truth[1])
    assert np.isclose(b[0] + x.mean(axis=0) @ b[1:], y.mean())


def test_leave_one_out_scores_a_perfect_relation_as_near_exact_with_the_right_direction():
    x, y, _ = _data()
    y = y - y.mean()  # grows and shrinks about equally often

    error, direction = fit.leave_one_out(x, y)

    assert error < 0.1 and direction >= 0.9


def test_the_table_row_is_ready_to_paste_and_names_no_clip():
    x, _, truth = _data()

    row = fit.table_row("hevc", x, truth)

    assert row.startswith("  hevc: { b: [-1.00000, 0.50000, 0.02000, 0.10000, 0.30000]")
    assert "range: { density:" in row and "qp:" in row

"""Regression tests for Pages propagation; no network and no source payloads."""
import unittest
from unittest.mock import patch, call
import verify_deployed_rate_view as verifier


class DeploymentRetryTests(unittest.TestCase):
    @patch.object(verifier, "time")
    @patch.object(verifier, "verify_live")
    @patch.object(verifier, "verify_one")
    def test_immediate_success_checks_every_file(self, one, live, clock):
        self.assertTrue(verifier.verify_deployed())
        self.assertEqual(one.call_args_list, [call(name, limit, retries=1) for name, limit in verifier.ALLOWED.items()])
        live.assert_called_once_with(retries=1)
        clock.sleep.assert_not_called()

    @patch.object(verifier, "time")
    @patch.object(verifier, "verify_live")
    @patch.object(verifier, "verify_one")
    def test_stale_ratedata_retries_entire_view(self, one, live, clock):
        live.side_effect = [ValueError("stale"), True]
        self.assertTrue(verifier.verify_deployed(attempts=2, delay_seconds=15))
        expected = [call(name, limit, retries=1) for name, limit in verifier.ALLOWED.items()]
        self.assertEqual(one.call_args_list, expected * 2)
        self.assertEqual(live.call_count, 2)
        clock.sleep.assert_called_once_with(15)

    @patch.object(verifier, "time")
    @patch.object(verifier, "verify_live")
    @patch.object(verifier, "verify_one")
    def test_persistent_mismatch_fails_closed(self, one, live, clock):
        one.side_effect = ValueError("stale")
        with self.assertRaisesRegex(ValueError, "never matched"):
            verifier.verify_deployed(attempts=3, delay_seconds=15)
        self.assertEqual(one.call_count, 3)
        live.assert_not_called()
        self.assertEqual(clock.sleep.call_args_list, [call(15), call(15)])

    @patch.object(verifier, "time")
    @patch.object(verifier, "verify_live")
    @patch.object(verifier, "verify_one")
    def test_no_partial_acceptance_when_final_rate_page_mismatches(self, one, live, clock):
        live.side_effect = ValueError("mismatch")
        with self.assertRaises(ValueError):
            verifier.verify_deployed(attempts=2)
        self.assertEqual(one.call_count, len(verifier.ALLOWED) * 2)
        self.assertEqual(live.call_count, 2)

    def test_invalid_retry_count(self):
        with self.assertRaises(ValueError):
            verifier.verify_deployed(attempts=0)


if __name__ == "__main__":
    unittest.main()

import unittest

from vision.hand_stream import update_pinch_state


class PinchHysteresisTests(unittest.TestCase):
    def test_engage_release_and_intermediate_values_retain_state(self):
        self.assertFalse(update_pinch_state(False, 0.060))
        self.assertTrue(update_pinch_state(False, 0.059))
        self.assertTrue(update_pinch_state(True, 0.070))
        self.assertTrue(update_pinch_state(True, 0.085))
        self.assertFalse(update_pinch_state(True, 0.086))


if __name__ == "__main__":
    unittest.main()

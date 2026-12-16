import os
import unittest
from unittest.mock import patch

from speech_language import speech_language


class SpeechLanguageTest(unittest.TestCase):
    def test_selects_english_by_default_and_accepts_supported_languages(self):
        for value, expected in (("", "en"), (" FR ", "fr"), ("pl", "pl")):
            with self.subTest(value=value), patch.dict(os.environ, {"TUTOR_LANGUAGE": value}):
                self.assertEqual(speech_language(), expected)

        with patch.dict(os.environ, {"TUTOR_LANGUAGE": "ja"}):
            with self.assertRaisesRegex(ValueError, "TUTOR_LANGUAGE must be one of"):
                speech_language()

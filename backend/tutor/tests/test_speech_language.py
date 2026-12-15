import os
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from speech_language import phonon_directory, speech_language


class SpeechLanguageTest(unittest.TestCase):
    def test_selects_english_by_default_and_accepts_supported_languages(self):
        for value, expected in (("", "en"), (" FR ", "fr"), ("pl", "pl")):
            with self.subTest(value=value), patch.dict(os.environ, {"TUTOR_LANGUAGE": value}):
                self.assertEqual(speech_language(), expected)

        with patch.dict(os.environ, {"TUTOR_LANGUAGE": "ja"}):
            with self.assertRaisesRegex(ValueError, "TUTOR_LANGUAGE must be one of"):
                speech_language()

    def test_keeps_legacy_polish_models_with_the_polish_configuration(self):
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / "config.json").touch()
            self.assertEqual(phonon_directory(root, "en"), root / "en")
            self.assertEqual(phonon_directory(root, "pl"), root)
            (root / "pl").mkdir()
            self.assertEqual(phonon_directory(root, "pl"), root / "pl")

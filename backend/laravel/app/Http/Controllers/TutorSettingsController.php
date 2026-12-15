<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class TutorSettingsController extends Controller
{
    public function update(Request $request): JsonResponse
    {
        $settings = $request->validate([
            'tutor_instructions' => ['present', 'nullable', 'string', 'not_regex:/\x00/'],
        ]);

        $user = $request->user();
        $user->tutor_instructions = $settings['tutor_instructions'];
        $user->save();

        return response()->json($settings)->header('Cache-Control', 'no-store, private');
    }
}

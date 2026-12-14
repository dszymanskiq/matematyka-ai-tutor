<?php

namespace App\Http\Controllers;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;

class TutorTurnController extends Controller
{
    public function __invoke(Request $request): JsonResponse
    {
        $turn = $request->validate([
            'recording' => ['nullable', 'file', 'max:768'],
            'history' => ['nullable', 'json'],
        ]);

        $tutor = Http::baseUrl(config('services.tutor.url'))
            ->acceptJson()
            ->connectTimeout(2)
            ->timeout(45)
            ->asMultipart();

        if ($recording = $request->file('recording')) {
            $tutor->attach('recording', $recording->getContent(), 'turn.wav');
        }

        try {
            $response = $tutor->post('/turns', ['history' => $turn['history'] ?? '[]']);
        } catch (ConnectionException) {
            return response()->json(['message' => 'The tutor is unavailable. Try again shortly.'], 503);
        }

        if ($response->unprocessableEntity() && is_string($response->json('detail'))) {
            return response()->json(['message' => $response->json('detail')], 422);
        }

        if (! $response->successful()) {
            return response()->json(['message' => 'The tutor is unavailable. Try again shortly.'], 503);
        }

        return response()->json($response->json())->header('Cache-Control', 'no-store');
    }
}

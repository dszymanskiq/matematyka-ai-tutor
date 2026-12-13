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
            'message' => ['required_without:recording', 'prohibits:recording', 'nullable', 'string', 'max:600'],
            'recording' => ['required_without:message', 'nullable', 'file', 'max:768'],
            'history' => ['nullable', 'json', 'max:12000'],
        ]);

        $tutor = Http::acceptJson()->asMultipart()->connectTimeout(2)->timeout(45);
        $fields = ['history' => $turn['history'] ?? '[]'];
        $recording = $request->file('recording');

        if ($recording) {
            $tutor->attach('recording', $recording->getContent(), 'recording');
        } else {
            $fields['message'] = $turn['message'];
        }

        try {
            $response = $tutor->post(rtrim(config('services.tutor.url'), '/').'/turns', $fields);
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

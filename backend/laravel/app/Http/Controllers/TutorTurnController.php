<?php

namespace App\Http\Controllers;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;

class TutorTurnController extends Controller
{
    public function greeting(): JsonResponse
    {
        return $this->forward('GET', '/greeting', $this->tutor());
    }

    public function __invoke(Request $request): JsonResponse
    {
        $turn = $request->validate([
            'recording' => ['required', 'file', 'max:768'],
            'history' => ['nullable', 'json', 'max:12000'],
        ]);

        $tutor = $this->tutor()->attach('recording', $request->file('recording')->getContent(), 'turn.wav');

        return $this->forward('POST', '/turns', $tutor, [
            'multipart' => ['history' => $turn['history'] ?? '[]'],
        ]);
    }

    private function tutor(): PendingRequest
    {
        return Http::baseUrl(config('services.tutor.url'))->acceptJson()->connectTimeout(2)->timeout(45);
    }

    private function forward(string $method, string $path, PendingRequest $tutor, array $options = []): JsonResponse
    {
        try {
            $response = $tutor->send($method, $path, $options);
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

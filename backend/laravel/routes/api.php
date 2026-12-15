<?php

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;

Route::get('/me', function (Request $request): JsonResponse {
    return response()->json($request->user()->only(['id', 'name', 'email', 'tutor_instructions']))
        ->header('Cache-Control', 'no-store, private');
})->middleware(['auth:sanctum', 'throttle:24,1']);

Route::patch('/tutor-settings', function (Request $request): JsonResponse {
    $settings = $request->validate([
        'tutor_instructions' => ['present', 'nullable', 'string', 'max:2000', 'not_regex:/\x00/'],
    ]);

    $user = $request->user();
    $user->tutor_instructions = $settings['tutor_instructions'];
    $user->save();

    return response()->json($settings)->header('Cache-Control', 'no-store, private');
})->middleware('auth:sanctum');

Route::get('/health', function (): JsonResponse {
    try {
        $tutor = Http::acceptJson()
            ->connectTimeout(1)
            ->timeout(2)
            ->get(rtrim(config('services.tutor.url'), '/').'/health');

        $tutorIsHealthy = $tutor->successful() && $tutor->json('status') === 'ok';
    } catch (ConnectionException) {
        $tutorIsHealthy = false;
    }

    return response()->json([
        'laravel' => 'ok',
        'tutor' => $tutorIsHealthy ? 'ok' : 'unavailable',
    ], $tutorIsHealthy ? 200 : 503);
});

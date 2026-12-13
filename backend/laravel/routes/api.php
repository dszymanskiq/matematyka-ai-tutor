<?php

use App\Http\Controllers\TutorTurnController;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;

Route::get('/me', function (Request $request): JsonResponse {
    return response()->json($request->user()->only(['id', 'name', 'email']))
        ->header('Cache-Control', 'no-store, private');
})->middleware('auth:sanctum');

Route::middleware(['auth:sanctum', 'throttle:24,1'])->group(function (): void {
    Route::get('/tutor/greeting', [TutorTurnController::class, 'greeting']);
    Route::post('/tutor/turns', TutorTurnController::class);
});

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

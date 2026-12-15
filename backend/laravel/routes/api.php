<?php

use App\Http\Controllers\LessonController;
use App\Http\Controllers\TutorSettingsController;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;

Route::get('/me', function (Request $request): JsonResponse {
    return response()->json($request->user()->only(['id', 'name', 'email', 'tutor_instructions']))
        ->header('Cache-Control', 'no-store, private');
})->middleware(['auth:sanctum', 'throttle:24,1']);

Route::patch('/tutor-settings', [TutorSettingsController::class, 'update'])
    ->middleware('auth:sanctum');

Route::middleware('auth:sanctum')->group(function () {
    Route::get('/lessons', [LessonController::class, 'index']);
    Route::post('/lessons', [LessonController::class, 'store']);
    Route::delete('/lessons', [LessonController::class, 'destroyAll']);

    Route::prefix('lessons/{lesson}')->whereNumber('lesson')->group(function () {
        $notFound = fn () => response()->json(['message' => 'Not Found'], 404);
        Route::get('/', [LessonController::class, 'show'])
            ->can('manage', 'lesson')->missing($notFound);
        Route::patch('/', [LessonController::class, 'update'])
            ->can('manage', 'lesson')->missing($notFound);
        Route::delete('/', [LessonController::class, 'destroy'])
            ->missing(fn () => response()->noContent());
    });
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

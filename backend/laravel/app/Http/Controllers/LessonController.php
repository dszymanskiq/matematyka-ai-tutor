<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

class LessonController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $lessons = $request->user()->lessons()->latest('id')->paginate(5, ['id', 'created_at']);

        return response()->json([
            'data' => $lessons->items(),
            'current_page' => $lessons->currentPage(),
            'last_page' => $lessons->lastPage(),
        ])->header('Cache-Control', 'no-store, private');
    }

    public function store(Request $request): JsonResponse
    {
        $lesson = $request->user()->lessons()->create();

        return response()->json(['id' => $lesson->id], 201);
    }

    public function show(Request $request, string $lesson): JsonResponse
    {
        abort_if(filter_var($lesson, FILTER_VALIDATE_INT) === false, 404);
        $record = $request->user()->lessons()->findOrFail($lesson);

        return response()->json($record->only(['id', 'progress', 'version']))
            ->header('Cache-Control', 'no-store, private');
    }

    public function update(Request $request, string $lesson): JsonResponse
    {
        abort_if(filter_var($lesson, FILTER_VALIDATE_INT) === false, 404);
        $data = $request->validate([
            'version' => ['required', 'integer', 'between:0,2147483646'],
            'progress' => ['required', 'array:board_size,edits,history'],
            'progress.board_size' => ['sometimes', 'required', 'array:width,height'],
            'progress.board_size.width' => ['required_with:progress.board_size', 'integer', 'min:1'],
            'progress.board_size.height' => ['required_with:progress.board_size', 'integer', 'min:1'],
            'progress.edits' => ['present', 'array', 'list'],
            'progress.edits.*' => ['required', 'array'],
            'progress.history' => ['present', 'array', 'list'],
            'progress.history.*' => ['required', 'array:role,content'],
            'progress.history.*.role' => ['required', 'in:user,assistant'],
            'progress.history.*.content' => ['required', 'string'],
        ]);
        $version = (int) $data['version'];
        $progress = $data['progress'];
        $lessonQuery = $request->user()->lessons()->whereKey($lesson);

        $updated = (clone $lessonQuery)->where('version', $version)->increment('version', 1, [
            'progress' => json_encode($progress, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION),
        ]);
        if (! $updated) {
            $record = $lessonQuery->firstOrFail();
            abort_unless($record->version === $version + 1 && $record->progress === $progress, 409);
        }

        return response()->json(['version' => $version + 1]);
    }

    public function destroy(Request $request, string $lesson): Response
    {
        abort_if(filter_var($lesson, FILTER_VALIDATE_INT) === false, 404);
        $request->user()->lessons()->whereKey($lesson)->delete();

        return response()->noContent();
    }

    public function destroyAll(Request $request): Response
    {
        $request->user()->lessons()->delete();

        return response()->noContent();
    }
}

<?php

namespace App\Http\Controllers;

use App\Models\Lesson;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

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

    public function show(Lesson $lesson): JsonResponse
    {
        return response()->json($lesson->only(['id', 'progress', 'version']))
            ->header('Cache-Control', 'no-store, private');
    }

    public function update(Request $request, Lesson $lesson): JsonResponse
    {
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

        $updated = Lesson::query()->whereKey($lesson)->where('version', $version)->increment('version', 1, [
            'progress' => json_encode($progress, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION),
        ]);
        if (! $updated) {
            $lesson->refresh();
            abort_unless($lesson->version === $version + 1 && $lesson->progress === $progress, 409);
        }

        return response()->json(['version' => $version + 1]);
    }

    public function destroy(Lesson $lesson): Response
    {
        if (Gate::allows('manage', $lesson)) {
            $lesson->delete();
        }

        return response()->noContent();
    }

    public function destroyAll(Request $request): Response
    {
        $request->user()->lessons()->delete();

        return response()->noContent();
    }
}

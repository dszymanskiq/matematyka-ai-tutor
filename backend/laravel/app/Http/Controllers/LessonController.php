<?php

namespace App\Http\Controllers;

use App\Http\Requests\UpdateLessonRequest;
use App\Http\Resources\LessonResource;
use App\Http\Resources\LessonSummaryResource;
use App\Models\Lesson;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Gate;

class LessonController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $lessons = $request->user()->lessons()->latest('id')
            ->paginate(5, ['id', 'created_at'])
            ->withPath($request->getPathInfo());

        return LessonSummaryResource::collection($lessons)
            ->response($request)
            ->header('Cache-Control', 'no-store, private');
    }

    public function store(Request $request): JsonResponse
    {
        $lesson = $request->user()->lessons()->create();

        return response()->json(['id' => $lesson->id], 201);
    }

    public function show(Lesson $lesson): LessonResource
    {
        return new LessonResource($lesson);
    }

    public function update(UpdateLessonRequest $request, Lesson $lesson): JsonResponse
    {
        $data = $request->validated();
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

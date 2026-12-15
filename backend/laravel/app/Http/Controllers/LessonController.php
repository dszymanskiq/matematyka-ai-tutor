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

    public function store(Request $request): Response
    {
        $request->user()->lessons()->create();

        return response()->noContent();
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

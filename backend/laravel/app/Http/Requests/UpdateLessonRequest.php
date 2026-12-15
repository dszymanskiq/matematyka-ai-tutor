<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdateLessonRequest extends FormRequest
{
    public function rules(): array
    {
        return [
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
        ];
    }
}

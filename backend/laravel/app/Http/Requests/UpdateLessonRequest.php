<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class UpdateLessonRequest extends FormRequest
{
    public function rules(): array
    {
        $history = $this->input('progress.history');

        return [
            'version' => ['required', 'integer', 'between:0,2147483646'],
            'progress' => ['required', 'array:board_size,edits,history,compact'],
            'progress.board_size' => ['sometimes', 'required', 'array:width,height'],
            'progress.board_size.width' => ['required_with:progress.board_size', 'integer', 'min:1'],
            'progress.board_size.height' => ['required_with:progress.board_size', 'integer', 'min:1'],
            'progress.edits' => ['present', 'array', 'list'],
            'progress.edits.*' => ['required', 'array'],
            'progress.history' => ['present', 'array', 'list'],
            'progress.history.*' => ['required', 'array:role,content'],
            'progress.history.*.role' => ['required', 'in:user,assistant'],
            'progress.history.*.content' => ['required', 'string'],
            'progress.compact' => ['sometimes', 'required', 'array:through,summary'],
            'progress.compact.through' => ['required_with:progress.compact', 'integer', 'min:1', 'max:'.(is_array($history) ? count($history) : 0)],
            'progress.compact.summary' => ['required_with:progress.compact', 'string'],
        ];
    }
}
